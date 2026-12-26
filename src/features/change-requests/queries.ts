import "server-only";
import { and, asc, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  acknowledgement,
  changeImpact,
  changeRequest,
  changeRequestWorkItem,
  feature,
  project,
  projectMember,
  requirement,
  requirementStakeholder,
  requirementVersion,
  workItemRef,
} from "@/db/schema";
import { type Actor, canDecide, hasRole } from "@/features/access";
import { people, visibleProjects } from "@/features/queries";
import { developmentStarted } from "@/features/requirements/service";
import { diffSnapshots } from "./diff";

export async function listChangeRequests(actor: Actor, f: { status?: string; projectId?: string } = {}) {
  const where: SQL[] = [visibleProjects(actor, changeRequest.projectId)];
  if (f.status === "open") where.push(sql`${changeRequest.status} in ('draft', 'pending_review')`);
  else if (f.status) where.push(sql`${changeRequest.status} = ${f.status}`);
  if (f.projectId) where.push(eq(changeRequest.projectId, f.projectId));
  const rows = await db
    .select({
      id: changeRequest.id,
      number: changeRequest.number,
      kind: changeRequest.kind,
      track: changeRequest.track,
      status: changeRequest.status,
      title: changeRequest.title,
      authorId: changeRequest.authorId,
      afterDevStart: changeRequest.afterDevStart,
      updatedAt: changeRequest.updatedAt,
      requirementNumber: requirement.number,
      requirementStatus: requirement.status,
      projectKey: project.key,
      pendingAcks: sql<number>`(select count(*)::int from ${acknowledgement} a where a.change_request_id = ${changeRequest.id} and a.acknowledged_at is null)`,
      totalAcks: sql<number>`(select count(*)::int from ${acknowledgement} a where a.change_request_id = ${changeRequest.id})`,
    })
    .from(changeRequest)
    .innerJoin(requirement, eq(requirement.id, changeRequest.requirementId))
    .innerJoin(project, eq(project.id, changeRequest.projectId))
    .where(and(...where))
    .orderBy(desc(changeRequest.updatedAt))
    .limit(200);
  const who = await people(rows.map((r) => r.authorId));
  return rows.map((r) => ({ ...r, authorName: who.get(r.authorId)?.name ?? "Unknown" }));
}

export async function getChangePage(actor: Actor, number: number) {
  const [row] = await db
    .select({ cr: changeRequest, req: requirement, proj: project, feat: feature })
    .from(changeRequest)
    .innerJoin(requirement, eq(requirement.id, changeRequest.requirementId))
    .innerJoin(project, eq(project.id, changeRequest.projectId))
    .innerJoin(feature, eq(feature.id, requirement.featureId))
    .where(and(eq(changeRequest.number, number), visibleProjects(actor, changeRequest.projectId)));
  if (!row) return null;
  const { cr, req, proj, feat } = row;

  const versionIds = [cr.baseVersionId, req.currentVersionId, cr.resultingVersionId].filter((x): x is string => Boolean(x));
  const [versions, impacts, acks, workItems, linked, stakeholders, members] = await Promise.all([
    versionIds.length
      ? db.select().from(requirementVersion).where(inArray(requirementVersion.id, versionIds))
      : Promise.resolve([]),
    db.select().from(changeImpact).where(eq(changeImpact.changeRequestId, cr.id)).orderBy(asc(changeImpact.team)),
    db.select().from(acknowledgement).where(eq(acknowledgement.changeRequestId, cr.id)),
    db.select().from(workItemRef).where(eq(workItemRef.requirementId, req.id)).orderBy(asc(workItemRef.adoId)),
    db.select().from(changeRequestWorkItem).where(eq(changeRequestWorkItem.changeRequestId, cr.id)),
    db.select().from(requirementStakeholder).where(eq(requirementStakeholder.requirementId, req.id)),
    db.select({ userId: projectMember.userId }).from(projectMember).where(eq(projectMember.projectId, proj.id)),
  ]);
  const base = versions.find((v) => v.id === cr.baseVersionId) ?? null;
  const current = versions.find((v) => v.id === req.currentVersionId) ?? null;
  const resulting = versions.find((v) => v.id === cr.resultingVersionId) ?? null;
  const who = await people([
    cr.authorId,
    cr.decidedBy,
    req.ownerId,
    ...impacts.map((i) => i.authorId),
    ...acks.map((a) => a.userId),
    ...stakeholders.map((s) => s.userId),
    ...members.map((m) => m.userId),
  ]);

  const isOpen = cr.status === "draft" || cr.status === "pending_review";
  // Open proposals are compared with the agreed version they are based on; decided
  // ones with what they replaced. Accepted ones show what they produced.
  const after = resulting ?? cr;
  const diff = diffSnapshots(base, after);
  const stale = isOpen && (req.currentVersionId ?? null) !== (cr.baseVersionId ?? null);
  const inDev = developmentStarted(req);
  const requiredTeams = cr.track === "standard" && inDev ? cr.affectedTeams.filter((t) => t !== "product") : [];
  const missingImpact = requiredTeams.filter((t) => !impacts.some((i) => i.team === t));
  const myAck = acks.find((a) => a.userId === actor.id) ?? null;

  return {
    cr,
    req,
    proj,
    feat,
    base,
    current,
    resulting,
    diff,
    stale,
    isOpen,
    inDev,
    requiredTeams,
    missingImpact,
    impacts,
    acks,
    myAck,
    workItems,
    linkedWorkItemIds: linked.map((l) => l.workItemId),
    stakeholderIds: stakeholders.map((s) => s.userId),
    members: members.map((m) => who.get(m.userId)!).filter(Boolean),
    who,
    canDecide: canDecide(actor, req, proj),
    canSubmit: cr.authorId === actor.id || canDecide(actor, req, proj),
    myTeams: (["product", "ux", "frontend", "backend", "qa"] as const).filter((t) => hasRole(actor, t)),
  };
}

export type ChangePage = NonNullable<Awaited<ReturnType<typeof getChangePage>>>;
