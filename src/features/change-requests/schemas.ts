import { z } from "zod";
import { TEAMS } from "@/db/schema";
import { isDesignUrl } from "@/lib/urls";

const text = (max: number, what: string) => z.string().trim().max(max, `${what} can have at most ${max} characters.`);

/** Why a change was accepted or deferred. */
export const decisionReasonSchema = text(2000, "The reason");
export const linkSchema = text(2048, "A link");

export const criterionSchema = z.object({
  id: z.uuid(),
  text: text(1000, "Each acceptance criterion").min(1, "Acceptance criteria cannot be empty."),
});

export const designRefSchema = z.object({
  id: z.uuid(),
  url: linkSchema.refine(isDesignUrl, "Design links must start with https:// and cannot contain a user name or hidden characters."),
  label: text(200, "A design label").min(1, "Give each design reference a label."),
  figmaVersion: text(200, "An agreed design version").optional(),
  screenshotUrl: linkSchema
    .refine((v) => v === "" || isDesignUrl(v), "Screenshot links must start with https:// and cannot contain a user name or hidden characters.")
    .optional(),
  note: text(1000, "A design note").optional(),
});

const uniqueIds = <T extends { id: string }>(items: T[]) => new Set(items.map((i) => i.id)).size === items.length;

export const proposalPatchSchema = z
  .object({
    title: text(200, "The title").min(1, "Title is required."),
    businessRule: text(5000, "The business rule").min(1, "Business rule is required."),
    notes: text(10000, "The notes"),
    acceptanceCriteria: z.array(criterionSchema).max(50, "Use at most 50 acceptance criteria.").refine(uniqueIds, "Duplicate criterion ids."),
    designRefs: z.array(designRefSchema).max(20, "Use at most 20 design links.").refine(uniqueIds, "Duplicate design reference ids."),
    reason: text(2000, "The reason"),
    affectedTeams: z.array(z.enum(TEAMS)).max(TEAMS.length),
    track: z.enum(["lightweight", "standard"]),
    workItemIds: z.array(z.uuid()).max(50, "Mark at most 50 work items."),
  })
  .partial()
  .strict();

export type ProposalPatch = z.input<typeof proposalPatchSchema>;

export const impactSchema = z.object({
  team: z.enum(TEAMS),
  summary: text(2000, "The impact").min(1, "Describe the impact."),
  estimatedHours: z
    .number()
    .min(0, "Hours cannot be negative.")
    .max(1000, "Enter at most 1000 hours.")
    .multipleOf(0.5, "Use whole or half hours.")
    .nullish(),
});
