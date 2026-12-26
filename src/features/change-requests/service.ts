import { and, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type { Conn, DB } from "@/db";
import {
  acknowledgement,
  changeImpact,
  changeRequest,
  changeRequestWorkItem,
  notification,
  projectMember,
  requirement,
  requirementStakeholder,
  requirementVersion,
  type Team,
  userRole,
} from "@/db/schema";
import { type Actor, assertProjectAccess, canDecide, fail, hasRole, pgCode } from "@/features/access";
import { audit, notify } from "@/features/events";
import { nextNumber } from "@/features/organizations/service";
import { developmentStarted, loadRequirement } from "@/features/requirements/service";
import { requireSmall } from "@/features/limits";
import { parseInput } from "@/features/validate";
import { diffSnapshots } from "./diff";
import { decisionReasonSchema, impactSchema, type ProposalPatch, proposalPatchSchema } from "./schemas";

const OPEN = ["draft", "pending_review"] as const;
type CR = typeof changeRequest.$inferSelect;
type Version = typeof requirementVersion.$inferSelect;

export const crHref = (number: number) => `/changes/${number}`;
const kindLabel = (k: CR["kind"]) => (k === "design" ? "Design change" : k === "baseline" ? "Baseline" : "Requirement change");

async function loadCr(conn: Conn, actor: Actor, crId: string) {
  const [cr] = await conn.select().from(changeRequest).where(eq(changeRequest.id, crId));
  if (!cr) return fail("not_found", "Change request not found.");
  const { req, proj } = await loadRequirement(conn, actor, cr.requirementId, "Change request not found.");
  return { cr, req, proj };
}

/**
 * Stakeholders of a requirement whose roles intersect the affected teams.
 * No affected teams named means everyone on the requirement. People who are no
 * longer in the project are left out: they could not open what they are asked about.
 */
async function stakeholdersFor(conn: Conn, requirementId: string, teams: Team[]) {
  const rows = await conn
    .select({ userId: requirementStakeholder.userId, role: userRole.role })
    .from(requirementStakeholder)
    .innerJoin(requirement, eq(requirement.id, requirementStakeholder.requirementId))
    .innerJoin(projectMember, and(eq(projectMember.projectId, requirement.projectId), eq(projectMember.userId, requirementStakeholder.userId)))
    .leftJoin(userRole, eq(userRole.userId, requirementStakeholder.userId))
    .where(eq(requirementStakeholder.requirementId, requirementId));
  const all = new Set(rows.map((r) => r.userId));
  if (!teams.length) return all;
  return new Set(rows.filter((r) => r.role && (teams as string[]).includes(r.role)).map((r) => r.userId));
}

/** Content rules that must hold before a proposal can be reviewed or accepted. */
function assertReady(cr: CR, base: Version | null) {
  if (!cr.title.trim() || !cr.businessRule.trim() || cr.acceptanceCriteria.length === 0)
    fail("invalid", "A proposal needs a title, a business rule and at least one acceptance criterion.");
  if (cr.kind === "baseline") return;
  if (!cr.reason.trim()) fail("invalid", "Explain why this change is needed.");
  if (base && !diffSnapshots(base, cr).changed) fail("invalid", "The proposal does not change anything yet.");
}

export async function proposeChange(db: DB, actor: Actor, input: { requirementId: string; kind: "requirement" | "design" }) {
  const { req } = await loadRequirement(db, actor, input.requirementId);
  return db.transaction(async (tx) => {
    // One at a time per requirement, and look before inserting, so the person is told which proposal is open.
    // "no key update" lets others still refer to the requirement: a plain "update" could deadlock with nextNumber().
    const [locked] = await tx.select({ currentVersionId: requirement.currentVersionId }).from(requirement).where(eq(requirement.id, req.id)).for("no key update");
    if (!locked.currentVersionId) return fail("invalid", "This requirement has no agreed baseline yet: edit its open baseline draft instead.");
    const [open] = await tx
      .select({ number: changeRequest.number })
      .from(changeRequest)
      .where(and(eq(changeRequest.requirementId, req.id), inArray(changeRequest.status, [...OPEN])));
    if (open) return fail("conflict", `CR-${open.number} is already open for this requirement. Add your changes to that proposal instead.`);
    const [v] = await tx.select().from(requirementVersion).where(eq(requirementVersion.id, locked.currentVersionId));
    const [cr] = await tx
      .insert(changeRequest)
      .values({
        orgId: actor.orgId,
        number: await nextNumber(tx, actor.orgId, "change"),
        projectId: req.projectId,
        requirementId: req.id,
        kind: input.kind,
        baseVersionId: v.id,
        title: v.title,
        businessRule: v.businessRule,
        notes: v.notes,
        acceptanceCriteria: v.acceptanceCriteria,
        designRefs: v.designRefs,
        authorId: actor.id,
      })
      .returning({ id: changeRequest.id, number: changeRequest.number });
    await audit(tx, { projectId: req.projectId, actorId: actor.id, entityType: "change_request", entityId: cr.id, action: "created", data: { kind: input.kind, base: v.version } });
    return cr;
  });
}

/** Any project member may refine an open proposal. `expectedRevision` guards against lost updates. */
export async function updateProposal(db: DB, actor: Actor, crId: string, expectedRevision: number, patch: ProposalPatch) {
  const { cr } = await loadCr(db, actor, crId);
  const data = parseInput(proposalPatchSchema, patch);
  const { workItemIds, ...fields } = data;

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(changeRequest)
      .set({ ...fields, revision: sql`${changeRequest.revision} + 1`, updatedAt: new Date() })
      .where(and(eq(changeRequest.id, crId), eq(changeRequest.revision, expectedRevision), inArray(changeRequest.status, [...OPEN])))
      .returning();
    if (!updated) return fail("conflict", "This proposal was changed or decided since you opened it. Reload to see the latest version.");
    requireSmall(actor, [updated.title, updated.businessRule, updated.notes, updated.acceptanceCriteria, updated.designRefs, updated.reason]);
    if (workItemIds) {
      await tx.delete(changeRequestWorkItem).where(eq(changeRequestWorkItem.changeRequestId, crId));
      if (workItemIds.length) {
        try {
          await tx
            .insert(changeRequestWorkItem)
            .values(workItemIds.map((workItemId) => ({ changeRequestId: crId, workItemId, requirementId: cr.requirementId })));
        } catch (e) {
          if (pgCode(e) === "23503") fail("invalid", "Affected work items must be linked to this requirement.");
          throw e;
        }
      }
    }
    await audit(tx, {
      projectId: cr.projectId,
      actorId: actor.id,
      entityType: "change_request",
      entityId: crId,
      action: "edited",
      data: { revision: updated.revision, fields: Object.keys(data) },
    });
    return updated;
  });
}

export async function submitForReview(db: DB, actor: Actor, crId: string) {
  const { cr, req, proj } = await loadCr(db, actor, crId);
  if (cr.authorId !== actor.id && !canDecide(actor, req, proj)) fail("forbidden", "Only the author or owner can submit this proposal.");
  if (cr.status !== "draft") fail("conflict", "Only drafts can be submitted for review.");
  const base = cr.baseVersionId
    ? (await db.select().from(requirementVersion).where(eq(requirementVersion.id, cr.baseVersionId)))[0]
    : null;
  assertReady(cr, base);
  await db.transaction(async (tx) => {
    const [ok] = await tx
      .update(changeRequest)
      .set({ status: "pending_review", submittedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(changeRequest.id, crId), eq(changeRequest.status, "draft")))
      .returning({ id: changeRequest.id });
    if (!ok) fail("conflict", "This proposal was changed since you opened it.");
    const recipients = await stakeholdersFor(tx, req.id, cr.affectedTeams);
    recipients.add(req.ownerId);
    await notify(tx, actor.id, recipients, {
      kind: cr.kind === "design" ? "design_change" : "change_proposed",
      title: `${kindLabel(cr.kind)} proposed for REQ-${req.number}: ${cr.title}`,
      href: crHref(cr.number),
    });
    await audit(tx, { projectId: cr.projectId, actorId: actor.id, entityType: "change_request", entityId: crId, action: "submitted" });
  });
}

export async function recordImpact(
  db: DB,
  actor: Actor,
  crId: string,
  input: { team: Team; summary: string; estimatedHours?: number | null },
) {
  const { cr, req } = await loadCr(db, actor, crId);
  const data = parseInput(impactSchema, input);
  if (!hasRole(actor, data.team)) fail("forbidden", `Only ${data.team} members can record ${data.team} impact.`);
  await db.transaction(async (tx) => {
    // Waits for a decision in progress, so an impact is never added to a decided proposal.
    const [open] = await tx
      .select({ revision: changeRequest.revision })
      .from(changeRequest)
      .where(and(eq(changeRequest.id, crId), inArray(changeRequest.status, [...OPEN])))
      .for("update");
    if (!open) return fail("conflict", "This proposal has already been decided.");
    const values = {
      summary: data.summary,
      estimatedHours: data.estimatedHours ?? null,
      authorId: actor.id,
      crRevision: open.revision,
      updatedAt: new Date(),
    };
    await tx
      .insert(changeImpact)
      .values({ changeRequestId: crId, team: data.team, ...values })
      .onConflictDoUpdate({ target: [changeImpact.changeRequestId, changeImpact.team], set: values });
    await notify(tx, actor.id, [cr.authorId, req.ownerId], {
      kind: "impact_recorded",
      title: `${data.team} impact recorded on CR-${cr.number}`,
      href: crHref(cr.number),
    });
    await audit(tx, { projectId: cr.projectId, actorId: actor.id, entityType: "change_request", entityId: crId, action: "impact_recorded", data: { team: data.team, estimatedHours: values.estimatedHours } });
  });
}

/** Locks the change request and its requirement, and checks the decider. */
async function lockForDecision(tx: Conn, actor: Actor, crId: string) {
  const [cr] = await tx.select().from(changeRequest).where(eq(changeRequest.id, crId)).for("update");
  if (!cr) return fail("not_found", "Change request not found.");
  const proj = await assertProjectAccess(tx, actor, cr.projectId, "Change request not found.");
  const [req] = await tx.select().from(requirement).where(eq(requirement.id, cr.requirementId)).for("update");
  if (!canDecide(actor, req, proj)) fail("forbidden", "Only the requirement owner or project owner can decide on changes.");
  if (!(OPEN as readonly string[]).includes(cr.status)) fail("conflict", `CR-${cr.number} has already been ${cr.status.replace("_", " ")}.`);
  return { cr, req };
}

/**
 * Accepts a proposal atomically: verifies the baseline is still current, writes the
 * next immutable version, activates it, records the decision, assigns
 * acknowledgements, notifies stakeholders and audits — all or nothing.
 */
export async function acceptChange(db: DB, actor: Actor, crId: string, input: { expectedRevision: number; reason: string }) {
  const reason = parseInput(decisionReasonSchema, input.reason);
  return db.transaction(async (tx) => {
    const { cr, req } = await lockForDecision(tx, actor, crId);
    if (cr.revision !== input.expectedRevision)
      fail("conflict", "The proposal was edited after you opened it. Review the latest revision before accepting.");
    // IS NOT DISTINCT FROM semantics: a baseline has no base and the requirement no current version.
    if ((req.currentVersionId ?? null) !== (cr.baseVersionId ?? null))
      fail("conflict", "Another change was accepted for this requirement in the meantime. This proposal is based on an outdated version.");

    const base = cr.baseVersionId
      ? (await tx.select().from(requirementVersion).where(eq(requirementVersion.id, cr.baseVersionId)))[0]
      : null;
    assertReady(cr, base);

    const inDev = developmentStarted(req);
    if (cr.track === "standard" && inDev) {
      const teams = cr.affectedTeams.filter((t) => t !== "product");
      if (!teams.length) fail("invalid", "Standard changes after development starts must name the affected teams.");
      const done = await tx.select({ team: changeImpact.team }).from(changeImpact).where(eq(changeImpact.changeRequestId, crId));
      const missing = teams.filter((t) => !done.some((d) => d.team === t));
      if (missing.length) fail("invalid", `Impact review missing for: ${missing.join(", ")}.`);
    }

    const [{ last }] = await tx
      .select({ last: max(requirementVersion.version) })
      .from(requirementVersion)
      .where(eq(requirementVersion.requirementId, req.id));
    const versionNo = (last ?? 0) + 1;
    const [v] = await tx
      .insert(requirementVersion)
      .values({
        requirementId: req.id,
        version: versionNo,
        title: cr.title,
        businessRule: cr.businessRule,
        notes: cr.notes,
        acceptanceCriteria: cr.acceptanceCriteria,
        designRefs: cr.designRefs,
        changeRequestId: cr.id,
        acceptedBy: actor.id,
      })
      .returning();

    const now = new Date();
    await tx
      .update(changeRequest)
      .set({
        status: "accepted",
        resultingVersionId: v.id,
        decidedBy: actor.id,
        decidedAt: now,
        decisionReason: reason,
        afterDevStart: inDev,
        updatedAt: now,
      })
      .where(eq(changeRequest.id, cr.id));
    await tx
      .update(requirement)
      .set({ currentVersionId: v.id, status: req.status === "draft" ? "agreed" : req.status, updatedAt: now })
      .where(eq(requirement.id, req.id));

    // Acknowledgement is required for the agreed baseline and for every change once
    // development has started. Earlier refinements notify only, to avoid ack fatigue.
    const affected = await stakeholdersFor(tx, req.id, cr.affectedTeams);
    affected.delete(actor.id);
    if (cr.kind === "baseline" || inDev) {
      if (affected.size)
        await tx
          .insert(acknowledgement)
          .values([...affected].map((userId) => ({ changeRequestId: cr.id, versionId: v.id, userId })))
          .onConflictDoNothing();
      await notify(tx, actor.id, affected, {
        kind: "ack_required",
        title: `Please acknowledge REQ-${req.number} v${versionNo}: ${cr.title}`,
        href: crHref(cr.number),
      });
    }
    const everyone = await stakeholdersFor(tx, req.id, []);
    everyone.add(cr.authorId);
    if (cr.kind === "baseline" || inDev) for (const id of affected) everyone.delete(id);
    await notify(tx, actor.id, everyone, {
      kind: "change_accepted",
      title: `${kindLabel(cr.kind)} accepted: REQ-${req.number} is now v${versionNo}`,
      href: crHref(cr.number),
    });
    await audit(tx, {
      projectId: cr.projectId,
      actorId: actor.id,
      entityType: "change_request",
      entityId: cr.id,
      action: "accepted",
      data: { requirement: req.number, version: versionNo, revision: cr.revision, afterDevStart: inDev },
    });
    return { versionId: v.id, version: versionNo };
  });
}

export async function deferChange(db: DB, actor: Actor, crId: string, input: { reason: string }) {
  const reason = parseInput(decisionReasonSchema, input.reason);
  if (!reason) fail("invalid", "Give a reason for deferring.");
  await db.transaction(async (tx) => {
    const { cr, req } = await lockForDecision(tx, actor, crId);
    if (cr.kind === "baseline") fail("invalid", "A baseline cannot be deferred; keep refining it or accept it.");
    const now = new Date();
    await tx
      .update(changeRequest)
      .set({
        status: "deferred",
        decidedBy: actor.id,
        decidedAt: now,
        decisionReason: reason,
        afterDevStart: developmentStarted(req),
        updatedAt: now,
      })
      .where(eq(changeRequest.id, cr.id));
    const recipients = await stakeholdersFor(tx, req.id, cr.affectedTeams);
    recipients.add(cr.authorId);
    await notify(tx, actor.id, recipients, {
      kind: "change_deferred",
      title: `CR-${cr.number} deferred: REQ-${req.number} stays on its current version`,
      href: crHref(cr.number),
    });
    await audit(tx, { projectId: cr.projectId, actorId: actor.id, entityType: "change_request", entityId: cr.id, action: "deferred", data: { reason } });
  });
}

export async function withdrawChange(db: DB, actor: Actor, crId: string) {
  const { cr, req, proj } = await loadCr(db, actor, crId);
  if (cr.authorId !== actor.id && !canDecide(actor, req, proj)) fail("forbidden", "Only the author or owner can withdraw this proposal.");
  if (cr.kind === "baseline") fail("invalid", "The baseline draft cannot be withdrawn.");
  await db.transaction(async (tx) => {
    const [ok] = await tx
      .update(changeRequest)
      .set({ status: "withdrawn", updatedAt: new Date() })
      .where(and(eq(changeRequest.id, crId), inArray(changeRequest.status, [...OPEN])))
      .returning({ id: changeRequest.id });
    if (!ok) fail("conflict", "This proposal has already been decided.");
    await notify(tx, actor.id, [req.ownerId, cr.authorId], { kind: "change_withdrawn", title: `CR-${cr.number} withdrawn`, href: crHref(cr.number) });
    await audit(tx, { projectId: cr.projectId, actorId: actor.id, entityType: "change_request", entityId: crId, action: "withdrawn" });
  });
}

/** "I have read and understood this accepted change." Not an approval. */
export async function acknowledgeChange(db: DB, actor: Actor, crId: string) {
  const { cr } = await loadCr(db, actor, crId);
  await db.transaction(async (tx) => {
    const [ack] = await tx
      .update(acknowledgement)
      .set({ acknowledgedAt: new Date() })
      .where(and(eq(acknowledgement.changeRequestId, crId), eq(acknowledgement.userId, actor.id), isNull(acknowledgement.acknowledgedAt)))
      .returning();
    if (!ack) fail("not_found", "There is nothing for you to acknowledge on this change.");
    await tx
      .update(notification)
      .set({ readAt: new Date() })
      .where(and(eq(notification.userId, actor.id), eq(notification.href, crHref(cr.number)), isNull(notification.readAt)));
    await audit(tx, { projectId: cr.projectId, actorId: actor.id, entityType: "change_request", entityId: crId, action: "acknowledged", data: { versionId: ack.versionId } });
  });
}
