import "server-only";
import { and, asc, desc, eq, ilike, inArray, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  aiFinding,
  aiReview,
  changeRequest,
  decision,
  decisionRequirement,
  discussion,
  discussionReply,
  feature,
  project,
  projectMember,
  requirement,
  requirementDependency,
  requirementStakeholder,
  requirementVersion,
  workItemRef,
} from "@/db/schema";
import { type Actor, canDecide, isAdmin } from "@/features/access";
import { people, visibleProjects } from "@/features/queries";
import { refNumber } from "@/lib/refs";

const openCr = alias(changeRequest, "open_cr");
const OPEN = sql`${openCr.status} in ('draft', 'pending_review')`;

export async function listRequirements(
  actor: Actor,
  f: { projectId?: string; featureId?: string; status?: string; q?: string } = {},
) {
  const where: SQL[] = [visibleProjects(actor, requirement.projectId)];
  if (f.projectId) where.push(eq(requirement.projectId, f.projectId));
  if (f.featureId) where.push(eq(requirement.featureId, f.featureId));
  if (f.status) where.push(sql`${requirement.status} = ${f.status}`);
  if (f.q?.trim()) {
    const q = `%${f.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    const num = refNumber(f.q);
    where.push(
      or(
        ilike(requirementVersion.title, q),
        ilike(openCr.title, q),
        ilike(requirementVersion.businessRule, q),
        ...(num ? [eq(requirement.number, num)] : []),
      )!,
    );
  }
  const rows = await db
    .select({
      id: requirement.id,
      number: requirement.number,
      status: requirement.status,
      ownerId: requirement.ownerId,
      updatedAt: requirement.updatedAt,
      title: sql<string>`coalesce(${requirementVersion.title}, ${openCr.title})`,
      version: requirementVersion.version,
      designRefCount: sql<number>`coalesce(jsonb_array_length(${requirementVersion.designRefs}), 0)::int`,
      openCrNumber: openCr.number,
      openCrStatus: openCr.status,
      openCrKind: openCr.kind,
      featureId: feature.id,
      featureName: feature.name,
      projectKey: project.key,
      openQuestions: sql<number>`(select count(*)::int from ${discussion} d where d.requirement_id = ${requirement.id} and d.status = 'open')`,
      workItems: sql<number>`(select count(*)::int from ${workItemRef} w where w.requirement_id = ${requirement.id})`,
    })
    .from(requirement)
    .innerJoin(feature, eq(feature.id, requirement.featureId))
    .innerJoin(project, eq(project.id, requirement.projectId))
    .leftJoin(requirementVersion, eq(requirementVersion.id, requirement.currentVersionId))
    .leftJoin(openCr, and(eq(openCr.requirementId, requirement.id), OPEN))
    .where(and(...where))
    .orderBy(asc(project.key), asc(feature.name), asc(requirement.number));
  const owners = await people(rows.map((r) => r.ownerId));
  return rows.map((r) => ({ ...r, ownerName: owners.get(r.ownerId)?.name ?? "Unknown" }));
}

export type RequirementRow = Awaited<ReturnType<typeof listRequirements>>[number];

/** Everything the requirement detail page needs, or null when missing / not visible. */
export async function getRequirementPage(actor: Actor, number: number) {
  const [row] = await db
    .select({ req: requirement, proj: project, feat: feature })
    .from(requirement)
    .innerJoin(project, eq(project.id, requirement.projectId))
    .innerJoin(feature, eq(feature.id, requirement.featureId))
    .where(and(eq(requirement.number, number), visibleProjects(actor, requirement.projectId)));
  if (!row) return null;
  const { req, proj, feat } = row;

  const [versions, changes, stakeholders, workItems, deps, dependents, discussions, decisions, members, reviews] = await Promise.all([
    db.select().from(requirementVersion).where(eq(requirementVersion.requirementId, req.id)).orderBy(desc(requirementVersion.version)),
    db.select().from(changeRequest).where(eq(changeRequest.requirementId, req.id)).orderBy(desc(changeRequest.number)),
    db.select().from(requirementStakeholder).where(eq(requirementStakeholder.requirementId, req.id)),
    db.select().from(workItemRef).where(eq(workItemRef.requirementId, req.id)).orderBy(asc(workItemRef.adoId)),
    db
      .select({ id: requirement.id, number: requirement.number, title: requirementVersion.title })
      .from(requirementDependency)
      .innerJoin(requirement, eq(requirement.id, requirementDependency.dependsOnId))
      .leftJoin(requirementVersion, eq(requirementVersion.id, requirement.currentVersionId))
      .where(eq(requirementDependency.requirementId, req.id)),
    db
      .select({ id: requirement.id, number: requirement.number, title: requirementVersion.title })
      .from(requirementDependency)
      .innerJoin(requirement, eq(requirement.id, requirementDependency.requirementId))
      .leftJoin(requirementVersion, eq(requirementVersion.id, requirement.currentVersionId))
      .where(eq(requirementDependency.dependsOnId, req.id)),
    db.select().from(discussion).where(eq(discussion.requirementId, req.id)).orderBy(desc(discussion.createdAt)),
    db
      .select({ d: decision })
      .from(decisionRequirement)
      .innerJoin(decision, eq(decision.id, decisionRequirement.decisionId))
      .where(eq(decisionRequirement.requirementId, req.id))
      .orderBy(desc(decision.createdAt)),
    db.select({ userId: projectMember.userId }).from(projectMember).where(eq(projectMember.projectId, proj.id)),
    db.select().from(aiReview).where(eq(aiReview.requirementId, req.id)).orderBy(desc(aiReview.createdAt)).limit(3),
  ]);
  const replies = discussions.length
    ? await db.select().from(discussionReply).where(inArray(discussionReply.discussionId, discussions.map((d) => d.id))).orderBy(asc(discussionReply.createdAt))
    : [];
  const findings = reviews.length
    ? await db.select().from(aiFinding).where(inArray(aiFinding.reviewId, reviews.map((r) => r.id)))
    : [];

  const who = await people([
    req.ownerId,
    proj.ownerId,
    ...stakeholders.map((s) => s.userId),
    ...members.map((m) => m.userId),
    ...versions.map((v) => v.acceptedBy),
    ...changes.flatMap((c) => [c.authorId, c.decidedBy]),
    ...discussions.flatMap((d) => [d.authorId, d.assigneeId]),
    ...replies.map((r) => r.authorId),
    ...decisions.map((d) => d.d.ownerId),
  ]);

  const current = versions.find((v) => v.id === req.currentVersionId) ?? null;
  const open = changes.find((c) => c.status === "draft" || c.status === "pending_review") ?? null;
  return {
    req,
    proj,
    feat,
    current,
    open,
    versions,
    changes,
    stakeholders: stakeholders.map((s) => who.get(s.userId)!).filter(Boolean),
    members: members.map((m) => who.get(m.userId)!).filter(Boolean),
    workItems,
    deps,
    dependents,
    discussions: discussions.map((d) => ({ ...d, replies: replies.filter((r) => r.discussionId === d.id) })),
    decisions: decisions.map((d) => d.d),
    reviews: reviews.map((r) => ({ ...r, findings: findings.filter((f) => f.reviewId === r.id) })),
    who,
    canDecide: canDecide(actor, req, proj),
    isAdmin: isAdmin(actor),
  };
}

export type RequirementPage = NonNullable<Awaited<ReturnType<typeof getRequirementPage>>>;
