import "server-only";
import { and, desc, eq, type SQL, sql } from "drizzle-orm";
import { db } from "@/db";
import { acknowledgement, changeImpact, changeRequest, discussion, feature, project, requirement, reworkIncident } from "@/db/schema";
import type { Actor } from "@/features/access";
import { people, visibleProjects } from "@/features/queries";

/**
 * Pilot evidence computed from real records only. Nothing here is estimated or
 * extrapolated; metrics that the app cannot observe are reported as such in the UI.
 */
export async function getMetrics(actor: Actor, projectId?: string) {
  const scope = (col: Parameters<typeof visibleProjects>[1]): SQL =>
    and(visibleProjects(actor, col), projectId ? eq(col, projectId) : sql`true`)!;

  const [changes] = await db
    .select({
      reqAfterDev: sql<number>`count(*) filter (where ${changeRequest.kind} = 'requirement' and ${changeRequest.afterDevStart})::int`,
      designAfterDev: sql<number>`count(*) filter (where ${changeRequest.kind} = 'design' and ${changeRequest.afterDevStart})::int`,
      acceptedAfterDev: sql<number>`count(*) filter (where ${changeRequest.status} = 'accepted' and ${changeRequest.afterDevStart})::int`,
      deferredAfterDev: sql<number>`count(*) filter (where ${changeRequest.status} = 'deferred' and ${changeRequest.afterDevStart})::int`,
      acceptedBeforeDev: sql<number>`count(*) filter (where ${changeRequest.status} = 'accepted' and ${changeRequest.kind} <> 'baseline' and not ${changeRequest.afterDevStart})::int`,
      baselines: sql<number>`count(*) filter (where ${changeRequest.status} = 'accepted' and ${changeRequest.kind} = 'baseline')::int`,
    })
    .from(changeRequest)
    .where(and(scope(changeRequest.projectId), sql`${changeRequest.status} in ('accepted', 'deferred')`));

  const [acks] = await db
    .select({
      total: sql<number>`count(*)::int`,
      done: sql<number>`count(${acknowledgement.acknowledgedAt})::int`,
      within24h: sql<number>`count(*) filter (where ${acknowledgement.acknowledgedAt} - ${acknowledgement.assignedAt} <= interval '24 hours')::int`,
      medianHours: sql<number | null>`(percentile_cont(0.5) within group (order by extract(epoch from ${acknowledgement.acknowledgedAt} - ${acknowledgement.assignedAt}) / 3600) filter (where ${acknowledgement.acknowledgedAt} is not null))::float`,
      overdue: sql<number>`count(*) filter (where ${acknowledgement.acknowledgedAt} is null and now() - ${acknowledgement.assignedAt} > interval '24 hours')::int`,
    })
    .from(acknowledgement)
    .innerJoin(changeRequest, eq(changeRequest.id, acknowledgement.changeRequestId))
    .where(scope(changeRequest.projectId));

  const [questions] = await db
    .select({
      open: sql<number>`count(*) filter (where ${discussion.status} = 'open')::int`,
      oldestOpenDays: sql<number | null>`(extract(epoch from now() - min(${discussion.createdAt}) filter (where ${discussion.status} = 'open')) / 86400)::float`,
    })
    .from(discussion)
    .where(scope(discussion.projectId));

  const [estimates] = await db
    .select({ hours: sql<number>`coalesce(sum(${changeImpact.estimatedHours}), 0)::float`, n: sql<number>`count(*)::int` })
    .from(changeImpact)
    .innerJoin(changeRequest, eq(changeRequest.id, changeImpact.changeRequestId))
    .where(and(scope(changeRequest.projectId), eq(changeRequest.status, "accepted"), eq(changeRequest.afterDevStart, true)));

  const rework = await db
    .select({
      category: reworkIncident.category,
      incidents: sql<number>`count(*)::int`,
      hours: sql<number>`sum(${reworkIncident.hours})::float`,
    })
    .from(reworkIncident)
    .where(scope(reworkIncident.projectId))
    .groupBy(reworkIncident.category);

  const incidents = await db
    .select({ r: reworkIncident, projectKey: project.key, featureName: feature.name, requirementNumber: requirement.number })
    .from(reworkIncident)
    .innerJoin(project, eq(project.id, reworkIncident.projectId))
    .innerJoin(feature, eq(feature.id, reworkIncident.featureId))
    .leftJoin(requirement, eq(requirement.id, reworkIncident.requirementId))
    .where(scope(reworkIncident.projectId))
    .orderBy(desc(reworkIncident.occurredOn))
    .limit(100);
  const who = await people(incidents.map((i) => i.r.createdBy));

  return {
    changes,
    // Requests that still have time left are neither a hit nor a miss.
    acks: { ...acks, due: acks.done + acks.overdue },
    questions,
    estimates,
    rework,
    incidents: incidents.map((i) => ({ ...i.r, projectKey: i.projectKey, featureName: i.featureName, requirementNumber: i.requirementNumber, createdByName: who.get(i.r.createdBy)?.name ?? "Unknown" })),
  };
}

/** Feature and requirement options for the rework form. */
export async function reworkFormOptions(actor: Actor) {
  const features = await db
    .select({ id: feature.id, name: feature.name, projectId: project.id, projectKey: project.key })
    .from(feature)
    .innerJoin(project, eq(project.id, feature.projectId))
    .where(visibleProjects(actor, feature.projectId))
    .orderBy(project.key, feature.name);
  return features;
}
