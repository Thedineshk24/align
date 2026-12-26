import "server-only";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { changeRequest, decision, decisionRequirement, project, requirement } from "@/db/schema";
import type { Actor } from "@/features/access";
import { people, visibleProjects } from "@/features/queries";

export async function listDecisions(actor: Actor) {
  const rows = await db
    .select({ d: decision, projectKey: project.key, crNumber: changeRequest.number })
    .from(decision)
    .innerJoin(project, eq(project.id, decision.projectId))
    .leftJoin(changeRequest, eq(changeRequest.id, decision.changeRequestId))
    .where(visibleProjects(actor, decision.projectId))
    .orderBy(desc(decision.createdAt))
    .limit(200);
  const links = rows.length
    ? await db
        .select({ decisionId: decisionRequirement.decisionId, number: requirement.number })
        .from(decisionRequirement)
        .innerJoin(requirement, eq(requirement.id, decisionRequirement.requirementId))
        .where(inArray(decisionRequirement.decisionId, rows.map((r) => r.d.id)))
    : [];
  const who = await people(rows.map((r) => r.d.ownerId));
  return rows.map((r) => ({
    ...r.d,
    projectKey: r.projectKey,
    crNumber: r.crNumber,
    ownerName: who.get(r.d.ownerId)?.name ?? "Unknown",
    requirements: links.filter((l) => l.decisionId === r.d.id).map((l) => l.number).sort((a, b) => a - b),
  }));
}
