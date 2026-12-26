import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { changeRequest, discussion, feature, project, projectMember, requirement, workItemRef } from "@/db/schema";
import { type Actor, isAdmin } from "@/features/access";
import { people, visibleProjects } from "@/features/queries";

export async function listProjects(actor: Actor) {
  return db
    .select({
      id: project.id,
      key: project.key,
      name: project.name,
      description: project.description,
      // ponytail: outer refs spelled out; drizzle leaves columns unqualified in single-table selects.
      requirements: sql<number>`(select count(*)::int from ${requirement} r where r.project_id = "project"."id")`,
      openChanges: sql<number>`(select count(*)::int from ${changeRequest} c where c.project_id = "project"."id" and c.status in ('draft','pending_review'))`,
      openQuestions: sql<number>`(select count(*)::int from ${discussion} d where d.project_id = "project"."id" and d.status = 'open')`,
      members: sql<number>`(select count(*)::int from ${projectMember} m where m.project_id = "project"."id")`,
    })
    .from(project)
    .where(visibleProjects(actor, project.id))
    .orderBy(asc(project.key));
}

export async function getProjectPage(actor: Actor, key: string) {
  const [proj] = await db
    .select()
    .from(project)
    .where(and(eq(project.key, key.toUpperCase()), visibleProjects(actor, project.id)));
  if (!proj) return null;
  const [features, members, questions] = await Promise.all([
    db
      .select({
        id: feature.id,
        name: feature.name,
        description: feature.description,
        requirements: sql<number>`(select count(*)::int from ${requirement} r where r.feature_id = "feature"."id")`,
        openChanges: sql<number>`(select count(*)::int from ${changeRequest} c join ${requirement} r on r.id = c.requirement_id where r.feature_id = "feature"."id" and c.status in ('draft','pending_review'))`,
      })
      .from(feature)
      .where(eq(feature.projectId, proj.id))
      .orderBy(asc(feature.name)),
    db.select({ userId: projectMember.userId }).from(projectMember).where(eq(projectMember.projectId, proj.id)),
    db
      .select({ id: discussion.id, body: discussion.body, assigneeId: discussion.assigneeId, createdAt: discussion.createdAt, requirementNumber: requirement.number })
      .from(discussion)
      .innerJoin(requirement, eq(requirement.id, discussion.requirementId))
      .where(and(eq(discussion.projectId, proj.id), eq(discussion.status, "open")))
      .orderBy(desc(discussion.createdAt))
      .limit(20),
  ]);
  const who = await people([proj.ownerId, ...members.map((m) => m.userId), ...questions.map((q) => q.assigneeId)]);
  return {
    proj,
    features,
    members: members.map((m) => who.get(m.userId)!).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)),
    questions,
    who,
    isAdmin: isAdmin(actor),
  };
}

export async function getFeatureWorkItems(featureId: string) {
  return db
    .select({ id: workItemRef.id, adoId: workItemRef.adoId, url: workItemRef.url, title: workItemRef.title, type: workItemRef.type, relation: workItemRef.relation, requirementNumber: requirement.number })
    .from(workItemRef)
    .innerJoin(requirement, eq(requirement.id, workItemRef.requirementId))
    .where(eq(requirement.featureId, featureId))
    .orderBy(asc(workItemRef.adoId));
}
