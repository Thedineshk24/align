import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import { feature, requirement, reworkCategoryEnum, reworkIncident, TEAMS } from "@/db/schema";
import { type Actor, assertProjectAccess, fail } from "@/features/access";
import { audit } from "@/features/events";
import { parseInput } from "@/features/validate";
import { latestDay } from "@/lib/format";
import { refNumber } from "@/lib/refs";

export const reworkSchema = z.object({
  projectId: z.uuid(),
  featureId: z.uuid(),
  requirementId: z.uuid().nullish(),
  /** What the person typed, e.g. "REQ-12"; used instead of requirementId. */
  requirementRef: z.string().trim().default(""),
  category: z.enum(reworkCategoryEnum.enumValues),
  team: z.enum(TEAMS),
  description: z.string().trim().min(1, "Describe the rework.").max(2000),
  reason: z.string().trim().min(1, "Explain the cause.").max(2000),
  hours: z
    .number({ error: "Enter the actual hours." })
    .min(0.5, "Enter at least half an hour.")
    .max(1000, "Enter at most 1000 hours.")
    .multipleOf(0.5, "Use whole or half hours."),
  occurredOn: z.iso.date("Enter the date it happened."),
});

/** Actual (not estimated) rework hours, recorded by the team that did the work. */
export async function recordReworkIncident(db: DB, actor: Actor, input: z.input<typeof reworkSchema>) {
  const { requirementRef, ...p } = parseInput(reworkSchema, input);
  await assertProjectAccess(db, actor, p.projectId);
  if (p.occurredOn > latestDay()) fail("invalid", "The date cannot be in the future.");
  const [f] = await db.select({ id: feature.id }).from(feature).where(and(eq(feature.id, p.featureId), eq(feature.projectId, p.projectId)));
  if (!f) fail("invalid", "Feature is not in this project.");
  if (requirementRef) {
    const [r] = await db
      .select({ id: requirement.id })
      .from(requirement)
      .where(and(eq(requirement.number, refNumber(requirementRef) ?? 0), eq(requirement.projectId, p.projectId)));
    if (!r) return fail("invalid", `${requirementRef} is not in that project.`);
    p.requirementId = r.id;
  }
  if (p.requirementId) {
    const [r] = await db.select({ featureId: requirement.featureId }).from(requirement).where(eq(requirement.id, p.requirementId));
    if (r?.featureId !== p.featureId) fail("invalid", "Requirement is not part of that feature.");
  }
  const [row] = await db
    .insert(reworkIncident)
    .values({ ...p, requirementId: p.requirementId ?? null, createdBy: actor.id })
    .returning();
  await audit(db, { projectId: p.projectId, actorId: actor.id, entityType: "rework_incident", entityId: row.id, action: "recorded", data: { hours: p.hours } });
  return row;
}
