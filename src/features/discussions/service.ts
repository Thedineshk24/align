import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import { changeRequest, decision, decisionRequirement, discussion, discussionReply, requirement } from "@/db/schema";
import { type Actor, assertProjectAccess, canDecide, fail, isProjectMember, requireRole } from "@/features/access";
import { audit, notify } from "@/features/events";
import { nextNumber } from "@/features/organizations/service";
import { loadRequirement } from "@/features/requirements/service";
import { parseInput } from "@/features/validate";

const body = z.string().trim().min(1, "Write something first.").max(5000);
const reqHref = (n: number, tab = "discussion") => `/requirements/REQ-${n}?tab=${tab}`;

export async function createDiscussion(
  db: DB,
  actor: Actor,
  input: { requirementId: string; body: string; assigneeId?: string | null; version?: number | null },
) {
  const { req } = await loadRequirement(db, actor, input.requirementId);
  const text = parseInput(body, input.body);
  if (input.assigneeId && !(await isProjectMember(db, req.projectId, input.assigneeId)))
    fail("invalid", "Questions can only be assigned to project members.");
  return db.transaction(async (tx) => {
    const [d] = await tx
      .insert(discussion)
      .values({
        projectId: req.projectId,
        requirementId: req.id,
        authorId: actor.id,
        body: text,
        assigneeId: input.assigneeId || null,
        version: input.version ?? null,
      })
      .returning();
    if (d.assigneeId)
      await notify(tx, actor.id, [d.assigneeId], {
        kind: "question_assigned",
        title: `Question for you on REQ-${req.number}`,
        href: reqHref(req.number),
      });
    await audit(tx, { projectId: req.projectId, actorId: actor.id, entityType: "discussion", entityId: d.id, action: "created" });
    return d;
  });
}

async function loadDiscussion(db: DB, actor: Actor, discussionId: string) {
  const [d] = await db.select().from(discussion).where(eq(discussion.id, discussionId));
  if (!d) return fail("not_found", "Discussion not found.");
  const { req, proj } = await loadRequirement(db, actor, d.requirementId, "Discussion not found.");
  return { d, req, proj };
}

export async function replyToDiscussion(db: DB, actor: Actor, discussionId: string, input: { body: string }) {
  const { d, req } = await loadDiscussion(db, actor, discussionId);
  const text = parseInput(body, input.body);
  await db.transaction(async (tx) => {
    await tx.insert(discussionReply).values({ discussionId, authorId: actor.id, body: text });
    await notify(tx, actor.id, [d.authorId, ...(d.assigneeId ? [d.assigneeId] : [])], {
      kind: "discussion_reply",
      title: `New reply on REQ-${req.number}`,
      href: reqHref(req.number),
    });
  });
}

export async function setDiscussionResolved(db: DB, actor: Actor, discussionId: string, resolved: boolean) {
  const { d, req, proj } = await loadDiscussion(db, actor, discussionId);
  if (actor.id !== d.authorId && actor.id !== d.assigneeId && !canDecide(actor, req, proj))
    fail("forbidden", "Only the author, the assignee or the owner can resolve this.");
  await db
    .update(discussion)
    .set(resolved ? { status: "resolved", resolvedBy: actor.id, resolvedAt: new Date() } : { status: "open", resolvedBy: null, resolvedAt: null })
    .where(eq(discussion.id, discussionId));
  await audit(db, { projectId: d.projectId, actorId: actor.id, entityType: "discussion", entityId: d.id, action: resolved ? "resolved" : "reopened" });
}

const decisionSchema = z.object({
  projectId: z.uuid(),
  description: z.string().trim().min(1, "Describe the decision.").max(2000),
  reason: z.string().trim().min(1, "Record why it was decided.").max(4000),
  requirementIds: z.array(z.uuid()).min(1, "Link at least one affected requirement.").max(50),
  discussionId: z.uuid().nullish(),
  changeRequestId: z.uuid().nullish(),
});

/** Decisions are first-class records so they do not get buried in comment threads. */
export async function recordDecision(db: DB, actor: Actor, input: z.input<typeof decisionSchema>) {
  const p = parseInput(decisionSchema, input);
  await assertProjectAccess(db, actor, p.projectId);
  requireRole(actor, "product");
  const reqs = await db
    .select({ id: requirement.id, number: requirement.number })
    .from(requirement)
    .where(and(inArray(requirement.id, p.requirementIds), eq(requirement.projectId, p.projectId)));
  if (reqs.length !== new Set(p.requirementIds).size) fail("invalid", "Affected requirements must belong to this project.");
  if (p.discussionId) {
    const [d] = await db.select({ projectId: discussion.projectId }).from(discussion).where(eq(discussion.id, p.discussionId));
    if (d?.projectId !== p.projectId) fail("invalid", "Discussion is not in this project.");
  }
  if (p.changeRequestId) {
    const [c] = await db.select({ projectId: changeRequest.projectId }).from(changeRequest).where(eq(changeRequest.id, p.changeRequestId));
    if (c?.projectId !== p.projectId) fail("invalid", "Change request is not in this project.");
  }
  return db.transaction(async (tx) => {
    const [dec] = await tx
      .insert(decision)
      .values({
        orgId: actor.orgId,
        number: await nextNumber(tx, actor.orgId, "decision"),
        projectId: p.projectId,
        description: p.description,
        reason: p.reason,
        ownerId: actor.id,
        discussionId: p.discussionId ?? null,
        changeRequestId: p.changeRequestId ?? null,
      })
      .returning();
    await tx
      .insert(decisionRequirement)
      .values(reqs.map((r) => ({ decisionId: dec.id, requirementId: r.id, projectId: p.projectId })));
    if (p.discussionId)
      await tx
        .update(discussion)
        .set({ status: "resolved", resolvedBy: actor.id, resolvedAt: new Date() })
        .where(eq(discussion.id, p.discussionId));
    await audit(tx, { projectId: p.projectId, actorId: actor.id, entityType: "decision", entityId: dec.id, action: "recorded", data: { number: dec.number } });
    return dec;
  });
}
