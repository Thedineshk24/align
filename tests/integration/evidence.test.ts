import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { aiFinding, aiReview, changeRequest, decisionRequirement, discussion, notification } from "@/db/schema";
import { AppError } from "@/features/access";
import { createProject, createUser, setProjectMember } from "@/features/admin/service";
import { convertFindingToDiscussion, dismissFinding, runAiReview, type Reviewer } from "@/features/ai-review/service";
import { acceptChange } from "@/features/change-requests/service";
import { createDiscussion, recordDecision, replyToDiscussion, setDiscussionResolved } from "@/features/discussions/service";
import { getProjectPage, listProjects } from "@/features/projects/queries";
import { createRequirement } from "@/features/requirements/service";
import { recordReworkIncident } from "@/features/rework/service";
import { hasDb, makeTeam, makeUser, testDb } from "./fixtures";

const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof AppError ? e.code : `unexpected: ${String(e)}`));

describe.skipIf(!hasDb)("discussions, decisions, AI review, rework, admin", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  let t: Awaited<ReturnType<typeof makeTeam>>;
  let reqId: string;

  beforeAll(async () => {
    t = await makeTeam(db);
    const r = await createRequirement(db, t.product, {
      projectId: t.project.id,
      featureId: t.feature.id,
      title: "Free independent workshops",
      businessRule: "Independent workshops can be free.",
      criteria: ["A free independent workshop can be published."],
    });
    reqId = r.requirementId;
  });
  afterAll(() => pool?.end());

  it("counts requirements and open changes per project and feature", async () => {
    const page = await getProjectPage(t.product, t.project.key);
    expect(page?.features.find((f) => f.id === t.feature.id)).toMatchObject({ requirements: 1, openChanges: 1 });
    const [p] = (await listProjects(t.product)).filter((x) => x.id === t.project.id);
    expect(p).toMatchObject({ requirements: 1, openChanges: 1, members: 5 });
  });

  it("refuses to truncate append-only history", async () => {
    await expect(db.execute(sql`truncate audit_event`)).rejects.toThrow();
    await expect(db.execute(sql`truncate requirement_version cascade`)).rejects.toThrow();
  });

  it("creates an assigned question, notifies the assignee, and resolves it", async () => {
    const d = await createDiscussion(db, t.qa, { requirementId: reqId, body: "What happens to existing bookings?", assigneeId: t.product.id });
    const notes = await db.select().from(notification).where(eq(notification.userId, t.product.id));
    expect(notes.some((n) => n.kind === "question_assigned")).toBe(true);
    await replyToDiscussion(db, t.product, d.id, { body: "They keep their price." });
    expect(await code(setDiscussionResolved(db, t.frontend, d.id, true))).toBe("forbidden");
    await setDiscussionResolved(db, t.product, d.id, true);
    const [after] = await db.select().from(discussion).where(eq(discussion.id, d.id));
    expect(after.status).toBe("resolved");
    expect(await code(createDiscussion(db, t.qa, { requirementId: reqId, body: "   " }))).toBe("invalid");
  });

  it("records a decision linked to requirements and closes the source discussion", async () => {
    const d = await createDiscussion(db, t.backend, { requirementId: reqId, body: "Can one workshop mix free and paid categories?" });
    const dec = await recordDecision(db, t.product, {
      projectId: t.project.id,
      description: "A workshop's categories are either all free or all paid.",
      reason: "Avoids mixed checkout rules in the pilot.",
      requirementIds: [reqId],
      discussionId: d.id,
    });
    expect(dec.number).toBeGreaterThan(0);
    const links = await db.select().from(decisionRequirement).where(eq(decisionRequirement.decisionId, dec.id));
    expect(links).toHaveLength(1);
    const [closed] = await db.select().from(discussion).where(eq(discussion.id, d.id));
    expect(closed.status).toBe("resolved");
    expect(
      await code(recordDecision(db, t.qa, { projectId: t.project.id, description: "x", reason: "y", requirementIds: [reqId] })),
    ).toBe("forbidden");
  });

  it("refuses to run AI review without a configured provider (no fabricated output)", async () => {
    expect(await code(runAiReview(db, t.product, reqId, null))).toBe("invalid");
  });

  it("records an AI provider failure without changing the requirement", async () => {
    const failing: Reviewer = { model: "test:failing", review: async () => Promise.reject(new Error("upstream 503")) };
    const res = await runAiReview(db, t.product, reqId, failing);
    expect(res.ok).toBe(false);
    const [row] = await db.select().from(aiReview).where(eq(aiReview.id, res.reviewId));
    expect(row.ok).toBe(false);
    expect(row.error).toContain("upstream 503");
  });

  it("rejects malformed AI output instead of storing it", async () => {
    const bad = { model: "test:bad", review: async () => [{ category: "made_up", severity: "huge" }] } as unknown as Reviewer;
    const res = await runAiReview(db, t.product, reqId, bad);
    expect(res.ok).toBe(false);
  });

  it("stores findings against the reviewed proposal; findings can be dismissed or converted", async () => {
    const reviewer: Reviewer = {
      model: "test:stub",
      review: async ({ user }) => {
        expect(user).toContain("Independent workshops can be free.");
        return [
          { category: "edge_case", severity: "high", relatedRequirement: null, description: "What if a free workshop becomes dependent on a paid ticket?", suggestion: "Add a rule for converting workshop types." },
          { category: "qa_scenario", severity: "low", relatedRequirement: null, description: "Test publishing at price 0.", suggestion: "Add a criterion." },
        ];
      },
    };
    const res = await runAiReview(db, t.product, reqId, reviewer);
    expect(res.ok).toBe(true);
    const [review] = await db.select().from(aiReview).where(eq(aiReview.id, res.reviewId));
    expect(review.changeRequestId).not.toBeNull(); // the open baseline draft was reviewed
    expect(review.crRevision).toBe(1);
    const findings = await db.select().from(aiFinding).where(eq(aiFinding.reviewId, res.reviewId));
    expect(findings).toHaveLength(2);

    const d = await convertFindingToDiscussion(db, t.qa, findings[0].id);
    expect(d.body).toContain("free workshop becomes dependent");
    await dismissFinding(db, t.qa, findings[1].id);
    expect(await code(dismissFinding(db, t.qa, findings[1].id))).toBe("conflict");
    expect(await code(dismissFinding(db, t.outsider, findings[0].id))).toBe("not_found");
  });

  it("links a finding only to another requirement the reviewer was shown", async () => {
    const other = await createRequirement(db, t.product, {
      projectId: t.project.id, featureId: t.feature.id, title: "Workshop capacity", businessRule: "Rooms have a limit.", criteria: ["Full rooms are refused."], stakeholderIds: [],
    });
    const [cr] = await db.select().from(changeRequest).where(eq(changeRequest.id, other.changeRequestId));
    await acceptChange(db, t.product, cr.id, { expectedRevision: cr.revision, reason: "Agreed" });
    let shown: string[] = [];
    const reviewer: Reviewer = {
      model: "test:refs",
      review: async ({ user }) => {
        shown = [...user.matchAll(/ref="(REQ-\d+)"/g)].map((m) => m[1]); // the reviewed one first
        return [...shown, "REQ-999999"].map((relatedRequirement) => ({ category: "dependency", severity: "low", relatedRequirement, description: relatedRequirement, suggestion: "-" }));
      },
    };
    const res = await runAiReview(db, t.product, reqId, reviewer);
    expect(shown).toHaveLength(2);
    const findings = await db.select().from(aiFinding).where(eq(aiFinding.reviewId, res.reviewId));
    const linked = Object.fromEntries(findings.map((f) => [f.description, f.relatedRequirement]));
    expect(linked).toEqual({ [shown[0]]: null, [shown[1]]: shown[1], "REQ-999999": null });
  });

  it("records rework incidents with actual hours and validates them", async () => {
    const row = await recordReworkIncident(db, t.frontend, {
      projectId: t.project.id,
      featureId: t.feature.id,
      requirementId: reqId,
      category: "design_change",
      team: "frontend",
      description: "Rebuilt the pricing form after an unannounced layout change.",
      reason: "Figma updated without notice.",
      hours: 6.5,
      occurredOn: "2026-12-01",
    });
    expect(row.hours).toBe(6.5);
    expect(
      await code(
        recordReworkIncident(db, t.frontend, {
          projectId: t.project.id, featureId: t.feature.id, category: "other", team: "frontend",
          description: "x", reason: "y", hours: 0, occurredOn: "2026-12-01",
        }),
      ),
    ).toBe("invalid");
  });

  it("enforces admin-only user and membership management", async () => {
    const admin = await makeUser(db, "Ada", ["admin"]);
    expect(await code(createUser(db, t.product, { name: "X", email: "x@example.test", roles: [] }))).toBe("forbidden");
    const email = `new-${crypto.randomUUID().slice(0, 8)}@example.test`;
    const id = await createUser(db, admin, { name: "New Dev", email, roles: ["frontend"] });
    expect(await code(createUser(db, admin, { name: "Dup", email, roles: [] }))).toBe("conflict");

    const p = await createProject(db, admin, { key: `P${crypto.randomUUID().slice(0, 5).replace(/-/g, "")}`, name: "Pilot", ownerId: t.product.id });
    const newcomer = { id, name: "New Dev", email, roles: ["frontend" as const] };
    expect(await code(createDiscussionOnProject(p.id, newcomer))).toBe("not_found");
    await setProjectMember(db, admin, p.id, id, true);
    expect(await code(setProjectMember(db, admin, p.id, t.product.id, false))).toBe("invalid");
  });

  // A non-member probing a project they cannot see gets "not found", not "forbidden".
  async function createDiscussionOnProject(projectId: string, actor: { id: string; name: string; email: string; roles: ("frontend")[] }) {
    const { assertProjectAccess } = await import("@/features/access");
    return assertProjectAccess(db, actor, projectId);
  }
});
