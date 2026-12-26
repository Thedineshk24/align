import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Conn, DB } from "@/db";
import {
  acknowledgement,
  changeRequest,
  feature,
  project,
  requirement,
  requirementDependency,
  requirementStakeholder,
  workItemRef,
} from "@/db/schema";
import { type Actor, assertProjectAccess, canDecide, fail, hasRole, isProjectMember, pgCode, requireRole } from "@/features/access";
import { linkSchema, proposalPatchSchema } from "@/features/change-requests/schemas";
import { audit } from "@/features/events";
import { nextNumber } from "@/features/organizations/service";
import { requireSmall } from "@/features/limits";
import { parseInput } from "@/features/validate";
import { refNumber } from "@/lib/refs";
import { adoOrganisation, parseAdoWorkItemUrl } from "@/lib/urls";

export async function loadRequirement(conn: Conn, actor: Actor, requirementId: string, missing = "Requirement not found.") {
  const [req] = await conn.select().from(requirement).where(eq(requirement.id, requirementId));
  if (!req) return fail("not_found", missing);
  const proj = await assertProjectAccess(conn, actor, req.projectId, missing);
  return { req, proj };
}

/** Building has begun. A requirement marked done was built too: changing it is still a change after the fact. */
export const developmentStarted = (req: { status: string }) => req.status === "in_development" || req.status === "done";

export async function createRequirement(
  db: DB,
  actor: Actor,
  input: {
    projectId: string;
    featureId: string;
    title: string;
    businessRule: string;
    notes?: string;
    criteria: string[];
    ownerId?: string;
    stakeholderIds?: string[];
  },
) {
  await assertProjectAccess(db, actor, input.projectId);
  requireRole(actor, "product");
  const [f] = await db
    .select({ id: feature.id })
    .from(feature)
    .where(and(eq(feature.id, input.featureId), eq(feature.projectId, input.projectId)));
  if (!f) fail("not_found", "Feature not found in this project.");

  const ownerId = input.ownerId ?? actor.id;
  if (ownerId === actor.id && !(await isProjectMember(db, input.projectId, actor.id)))
    fail("invalid", "You would own this requirement, so you need to be a member. Add yourself to this project first, under Members.");
  const people = [...new Set([ownerId, ...(input.stakeholderIds ?? [])])];
  for (const id of people)
    if (!(await isProjectMember(db, input.projectId, id))) fail("invalid", "Owner and stakeholders must be project members.");

  const criteria = input.criteria.map((t) => t.trim()).filter(Boolean);
  if (!input.title.trim() || !input.businessRule.trim() || criteria.length === 0)
    fail("invalid", "Title, business rule and at least one acceptance criterion are required.");
  // The same limits as later edits: a draft that breaks them could not be edited any more.
  const content = parseInput(proposalPatchSchema, {
    title: input.title,
    businessRule: input.businessRule,
    notes: input.notes ?? "",
    acceptanceCriteria: criteria.map((text) => ({ id: randomUUID(), text })),
  });

  requireSmall(actor, content);

  return db.transaction(async (tx) => {
    const [req] = await tx
      .insert(requirement)
      .values({
        orgId: actor.orgId,
        number: await nextNumber(tx, actor.orgId, "requirement"),
        projectId: input.projectId,
        featureId: input.featureId,
        ownerId,
        createdBy: actor.id,
      })
      .returning();
    const [cr] = await tx
      .insert(changeRequest)
      .values({
        orgId: actor.orgId,
        number: await nextNumber(tx, actor.orgId, "change"),
        projectId: input.projectId,
        requirementId: req.id,
        kind: "baseline",
        title: content.title!,
        businessRule: content.businessRule!,
        notes: content.notes!,
        acceptanceCriteria: content.acceptanceCriteria!,
        designRefs: [],
        authorId: actor.id,
      })
      .returning();
    await tx.insert(requirementStakeholder).values(people.map((userId) => ({ requirementId: req.id, userId })));
    await audit(tx, {
      projectId: input.projectId,
      actorId: actor.id,
      entityType: "requirement",
      entityId: req.id,
      action: "created",
      data: { number: req.number, baselineChangeRequest: cr.number },
    });
    return { requirementId: req.id, number: req.number, changeRequestId: cr.id, changeRequestNumber: cr.number };
  });
}

/** Development has begun: from now on changes are "material" and need impact review + acknowledgement. */
export async function markDevelopmentStarted(db: DB, actor: Actor, requirementId: string) {
  const { req, proj } = await loadRequirement(db, actor, requirementId);
  if (!canDecide(actor, req, proj) && !hasRole(actor, "frontend", "backend"))
    fail("forbidden", "Only the owner or engineering can mark development as started.");
  if (req.status !== "agreed") fail("invalid", "Only an agreed requirement can move into development.");
  await db.transaction(async (tx) => {
    await tx
      .update(requirement)
      .set({ status: "in_development", devStartedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(requirement.id, req.id), eq(requirement.status, "agreed")));
    await audit(tx, { projectId: req.projectId, actorId: actor.id, entityType: "requirement", entityId: req.id, action: "development_started" });
  });
}

export async function setRequirementStatus(db: DB, actor: Actor, requirementId: string, status: "done" | "in_development") {
  const { req, proj } = await loadRequirement(db, actor, requirementId);
  if (!canDecide(actor, req, proj)) fail("forbidden", "Only the owner can change this status.");
  if (status === "done" && req.status !== "in_development") fail("invalid", "Only requirements in development can be marked done.");
  if (status === "in_development" && req.status !== "done") fail("invalid", "Use “Start development” instead.");
  await db.transaction(async (tx) => {
    await tx.update(requirement).set({ status, updatedAt: new Date() }).where(eq(requirement.id, req.id));
    await audit(tx, { projectId: req.projectId, actorId: actor.id, entityType: "requirement", entityId: req.id, action: `status_${status}` });
  });
}

export async function addStakeholder(db: DB, actor: Actor, requirementId: string, userId: string) {
  const { req } = await loadRequirement(db, actor, requirementId);
  if (!(await isProjectMember(db, req.projectId, userId))) fail("invalid", "Stakeholders must be project members.");
  await db.insert(requirementStakeholder).values({ requirementId, userId }).onConflictDoNothing();
  await audit(db, { projectId: req.projectId, actorId: actor.id, entityType: "requirement", entityId: req.id, action: "stakeholder_added", data: { userId } });
}

export async function removeStakeholder(db: DB, actor: Actor, requirementId: string, userId: string) {
  const { req, proj } = await loadRequirement(db, actor, requirementId);
  if (userId === req.ownerId) fail("invalid", "The owner is always a stakeholder.");
  if (!canDecide(actor, req, proj) && actor.id !== userId) fail("forbidden", "Only the owner can remove other stakeholders.");
  await db.transaction(async (tx) => {
    await tx
      .delete(requirementStakeholder)
      .where(and(eq(requirementStakeholder.requirementId, requirementId), eq(requirementStakeholder.userId, userId)));
    // Pending (never acknowledged) assignments on this requirement go with them; acknowledged ones are history.
    await tx
      .delete(acknowledgement)
      .where(
        and(
          eq(acknowledgement.userId, userId),
          isNull(acknowledgement.acknowledgedAt),
          inArray(
            acknowledgement.changeRequestId,
            tx.select({ id: changeRequest.id }).from(changeRequest).where(eq(changeRequest.requirementId, requirementId)),
          ),
        ),
      );
    await audit(tx, { projectId: req.projectId, actorId: actor.id, entityType: "requirement", entityId: req.id, action: "stakeholder_removed", data: { userId } });
  });
}

const workItemText = z.object({ url: linkSchema, title: z.string().trim().max(200).default(""), type: z.string().trim().max(50).default("") });

export async function addWorkItem(
  db: DB,
  actor: Actor,
  input: { requirementId: string; url: string; relation: "implements" | "tests" | "related"; title?: string; type?: string },
) {
  const { req } = await loadRequirement(db, actor, input.requirementId);
  const adoId = parseAdoWorkItemUrl(input.url);
  if (!adoId) return fail("invalid", "Enter an Azure DevOps work item URL (…/_workitems/edit/<id>).");
  const { url, title, type } = parseInput(workItemText, { url: input.url, title: input.title, type: input.type });
  try {
    const [wi] = await db
      .insert(workItemRef)
      .values({
        projectId: req.projectId,
        requirementId: req.id,
        adoId,
        org: adoOrganisation(input.url),
        url,
        relation: input.relation,
        title,
        type,
        createdBy: actor.id,
      })
      .returning();
    await audit(db, { projectId: req.projectId, actorId: actor.id, entityType: "requirement", entityId: req.id, action: "work_item_linked", data: { adoId } });
    return wi;
  } catch (e) {
    if (pgCode(e) === "23505") fail("conflict", `Work item ${adoId} is already linked.`);
    throw e;
  }
}

export async function removeWorkItem(db: DB, actor: Actor, workItemId: string) {
  const [wi] = await db.select().from(workItemRef).where(eq(workItemRef.id, workItemId));
  if (!wi) return fail("not_found", "Work item link not found.");
  await loadRequirement(db, actor, wi.requirementId, "Work item link not found.");
  try {
    await db.delete(workItemRef).where(eq(workItemRef.id, workItemId));
  } catch (e) {
    if (pgCode(e) === "23503") fail("conflict", "This work item is referenced by a change request and is kept for history.");
    throw e;
  }
  await audit(db, { projectId: wi.projectId, actorId: actor.id, entityType: "requirement", entityId: wi.requirementId, action: "work_item_unlinked", data: { adoId: wi.adoId } });
}

/** `dependsOn` is what the person typed: "REQ-12" or "12". */
export async function addDependency(db: DB, actor: Actor, requirementId: string, dependsOn: string) {
  const { req } = await loadRequirement(db, actor, requirementId);
  const number = refNumber(dependsOn);
  if (!number) return fail("invalid", "Enter a requirement number such as REQ-12.");
  const [dep] = await db.select().from(requirement).where(and(eq(requirement.number, number), eq(requirement.projectId, req.projectId)));
  if (!dep) return fail("invalid", `REQ-${number} is not in this project.`);
  if (dep.id === req.id) fail("invalid", "A requirement cannot depend on itself.");
  await db.transaction(async (tx) => {
    // One at a time per project: two opposite dependencies added together would each miss the other.
    await tx.select({ id: project.id }).from(project).where(eq(project.id, req.projectId)).for("no key update");
    const loop = await tx.execute(sql`
      with recursive needs(id) as (
        select ${dep.id}::uuid
        union
        select d.depends_on_id from ${requirementDependency} d join needs on d.requirement_id = needs.id
      )
      select 1 from needs where id = ${req.id}::uuid`);
    if (loop.rows.length) fail("invalid", `REQ-${number} already depends on REQ-${req.number}, directly or through others. This would make a loop.`);
    await tx.insert(requirementDependency).values({ projectId: req.projectId, requirementId, dependsOnId: dep.id }).onConflictDoNothing();
    await audit(tx, { projectId: req.projectId, actorId: actor.id, entityType: "requirement", entityId: req.id, action: "dependency_added", data: { dependsOn: number } });
  });
}

export async function removeDependency(db: DB, actor: Actor, requirementId: string, dependsOnId: string) {
  const { req } = await loadRequirement(db, actor, requirementId);
  await db
    .delete(requirementDependency)
    .where(and(eq(requirementDependency.requirementId, requirementId), eq(requirementDependency.dependsOnId, dependsOnId)));
  await audit(db, { projectId: req.projectId, actorId: actor.id, entityType: "requirement", entityId: req.id, action: "dependency_removed" });
}
