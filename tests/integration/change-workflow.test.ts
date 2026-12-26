import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acknowledgement, changeRequest, notification, requirement, requirementVersion } from "@/db/schema";
import { AppError } from "@/features/access";
import {
  acceptChange,
  acknowledgeChange,
  deferChange,
  proposeChange,
  recordImpact,
  submitForReview,
  updateProposal,
} from "@/features/change-requests/service";
import {
  addStakeholder,
  addWorkItem,
  createRequirement,
  markDevelopmentStarted,
} from "@/features/requirements/service";
import { figma, hasDb, makeTeam, testDb } from "./fixtures";

const rejects = async (p: Promise<unknown>, code: AppError["code"]) => {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e, `expected AppError(${code})`).toBeInstanceOf(AppError);
  expect((e as AppError).code).toBe(code);
};

describe.skipIf(!hasDb)("requirement change workflow", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  let t: Awaited<ReturnType<typeof makeTeam>>;

  beforeAll(async () => {
    t = await makeTeam(db);
  });
  afterAll(() => pool?.end());

  async function newBaselinedRequirement() {
    const r = await createRequirement(db, t.product, {
      projectId: t.project.id,
      featureId: t.feature.id,
      title: "Workshop price validation",
      businessRule: "Workshop ticket price must be greater than zero.",
      criteria: ["Paid workshops can be created.", "Zero price is rejected."],
      stakeholderIds: [t.ux.id, t.frontend.id, t.backend.id, t.qa.id],
    });
    const cr = await getCr(r.changeRequestId);
    await acceptChange(db, t.product, cr.id, { expectedRevision: cr.revision, reason: "Agreed in refinement" });
    return r;
  }

  const getCr = async (id: string) => (await db.select().from(changeRequest).where(eq(changeRequest.id, id)))[0];
  const getReq = async (id: string) => (await db.select().from(requirement).where(eq(requirement.id, id)))[0];

  it("lets Product create a requirement with a draft baseline, and rejects other roles", async () => {
    const r = await createRequirement(db, t.product, {
      projectId: t.project.id,
      featureId: t.feature.id,
      title: "Draft only",
      businessRule: "Rule",
      criteria: ["One"],
    });
    expect(r.number).toBeGreaterThan(0);
    const req = await getReq(r.requirementId);
    expect(req.status).toBe("draft");
    expect(req.currentVersionId).toBeNull();
    const cr = await getCr(r.changeRequestId);
    expect(cr.kind).toBe("baseline");
    expect(cr.status).toBe("draft");

    await rejects(
      createRequirement(db, t.qa, { projectId: t.project.id, featureId: t.feature.id, title: "x", businessRule: "y", criteria: ["z"] }),
      "forbidden",
    );
  });

  it("hides projects from non-members", async () => {
    await rejects(
      createRequirement(db, t.outsider, { projectId: t.project.id, featureId: t.feature.id, title: "x", businessRule: "y", criteria: ["z"] }),
      "not_found",
    );
  });

  it("accepting the baseline creates version 1 and acknowledgement assignments", async () => {
    const r = await newBaselinedRequirement();
    const req = await getReq(r.requirementId);
    expect(req.status).toBe("agreed");
    const [v1] = await db.select().from(requirementVersion).where(eq(requirementVersion.requirementId, r.requirementId));
    expect(v1.version).toBe(1);
    expect(req.currentVersionId).toBe(v1.id);
    const acks = await db.select().from(acknowledgement).where(eq(acknowledgement.changeRequestId, r.changeRequestId));
    expect(acks.map((a) => a.userId).sort()).toEqual([t.ux.id, t.frontend.id, t.backend.id, t.qa.id].sort());
    expect(acks.every((a) => a.versionId === v1.id && a.acknowledgedAt === null)).toBe(true);
  });

  it("keeps agreed versions immutable at the database level", async () => {
    const r = await newBaselinedRequirement();
    const req = await getReq(r.requirementId);
    await expect(
      db.update(requirementVersion).set({ title: "tampered" }).where(eq(requirementVersion.id, req.currentVersionId!)),
    ).rejects.toThrow();
    await expect(db.delete(requirementVersion).where(eq(requirementVersion.id, req.currentVersionId!))).rejects.toThrow();
  });

  it("only allows one open proposal per requirement", async () => {
    const r = await newBaselinedRequirement();
    await proposeChange(db, t.product, { requirementId: r.requirementId, kind: "requirement" });
    await rejects(proposeChange(db, t.ux, { requirementId: r.requirementId, kind: "design" }), "conflict");
  });

  it("rejects edits made against a stale revision", async () => {
    const r = await newBaselinedRequirement();
    const cr = await proposeChange(db, t.product, { requirementId: r.requirementId, kind: "requirement" });
    await updateProposal(db, t.product, cr.id, 1, { businessRule: "Independent workshops may be free." });
    await rejects(updateProposal(db, t.qa, cr.id, 1, { reason: "stale" }), "conflict");
  });

  it("runs the full post-development change: impact, accept, notify, acknowledge", async () => {
    const r = await newBaselinedRequirement();
    // Engineering links the ADO work item and development starts.
    const wi = await addWorkItem(db, t.backend, {
      requirementId: r.requirementId,
      url: "https://dev.azure.com/contoso/Events/_workitems/edit/4821",
      relation: "implements",
      title: "Workshop pricing API",
    });
    await markDevelopmentStarted(db, t.backend, r.requirementId);
    const v1Id = (await getReq(r.requirementId)).currentVersionId;

    // Product proposes a revised pricing rule.
    const cr = await proposeChange(db, t.product, { requirementId: r.requirementId, kind: "requirement" });
    const draft = await getCr(cr.id);
    await updateProposal(db, t.product, cr.id, draft.revision, {
      businessRule: "Independent workshops may have a zero price. Dependent workshops with paid primary tickets must be > 0.",
      acceptanceCriteria: [
        draft.acceptanceCriteria[0],
        { id: draft.acceptanceCriteria[1].id, text: "Zero price is accepted for independent workshops." },
      ],
      reason: "Partners run free independent workshops.",
      affectedTeams: ["backend", "qa"],
      track: "standard",
      workItemIds: [wi.id],
    });
    await submitForReview(db, t.product, cr.id);

    // Standard track after dev start requires an impact review from every affected team.
    let current = await getCr(cr.id);
    await rejects(acceptChange(db, t.product, cr.id, { expectedRevision: current.revision, reason: "ok" }), "invalid");

    await recordImpact(db, t.backend, cr.id, { team: "backend", summary: "Validation rule in pricing API", estimatedHours: 4 });
    await rejects(recordImpact(db, t.frontend, cr.id, { team: "backend", summary: "not my team" }), "forbidden");

    // QA adds the missing edge case.
    current = await getCr(cr.id);
    await updateProposal(db, t.qa, cr.id, current.revision, {
      acceptanceCriteria: [
        ...current.acceptanceCriteria,
        { id: crypto.randomUUID(), text: "Changing a free workshop to dependent on a paid ticket is rejected." },
      ],
    });
    await recordImpact(db, t.qa, cr.id, { team: "qa", summary: "Three new test cases", estimatedHours: 2 });

    // The owner sees revision N; a stale revision is a conflict.
    current = await getCr(cr.id);
    await rejects(acceptChange(db, t.product, cr.id, { expectedRevision: current.revision - 1, reason: "ok" }), "conflict");
    // Only the owner may decide.
    await rejects(acceptChange(db, t.backend, cr.id, { expectedRevision: current.revision, reason: "ok" }), "forbidden");

    const res = await acceptChange(db, t.product, cr.id, { expectedRevision: current.revision, reason: "Approved by PO" });
    expect(res.version).toBe(2);

    // Previous version preserved, new one current.
    const versions = await db.select().from(requirementVersion).where(eq(requirementVersion.requirementId, r.requirementId));
    expect(versions.map((v) => v.version).sort()).toEqual([1, 2]);
    expect(versions.find((v) => v.version === 1)?.id).toBe(v1Id);
    const req = await getReq(r.requirementId);
    expect(req.currentVersionId).toBe(res.versionId);
    expect(req.status).toBe("in_development");
    const accepted = await getCr(cr.id);
    expect(accepted.status).toBe("accepted");
    expect(accepted.afterDevStart).toBe(true);

    // Acks only for stakeholders on affected teams (backend, qa), tied to v2.
    const acks = await db.select().from(acknowledgement).where(eq(acknowledgement.changeRequestId, cr.id));
    expect(acks.map((a) => a.userId).sort()).toEqual([t.backend.id, t.qa.id].sort());
    expect(acks.every((a) => a.versionId === res.versionId)).toBe(true);

    // Notifications were written for the people asked to acknowledge.
    const notes = await db
      .select()
      .from(notification)
      .where(and(eq(notification.userId, t.backend.id), eq(notification.kind, "ack_required")));
    expect(notes.some((n) => n.href === `/changes/${accepted.number}`)).toBe(true);

    // Acknowledging: only the assignee, exactly once.
    await rejects(acknowledgeChange(db, t.frontend, cr.id), "not_found");
    await acknowledgeChange(db, t.backend, cr.id);
    await rejects(acknowledgeChange(db, t.backend, cr.id), "not_found");
    const [ack] = await db
      .select()
      .from(acknowledgement)
      .where(and(eq(acknowledgement.changeRequestId, cr.id), eq(acknowledgement.userId, t.backend.id)));
    expect(ack.acknowledgedAt).toBeInstanceOf(Date);
  });

  it("isolates acknowledgements between versions", async () => {
    const r = await newBaselinedRequirement();
    const baselineCr = r.changeRequestId;
    await acknowledgeChange(db, t.qa, baselineCr);

    const cr = await proposeChange(db, t.product, { requirementId: r.requirementId, kind: "requirement" });
    const draft = await getCr(cr.id);
    await updateProposal(db, t.product, cr.id, draft.revision, { title: "Workshop pricing rules", reason: "Clearer title", track: "lightweight" });
    const c = await getCr(cr.id);
    await acceptChange(db, t.product, cr.id, { expectedRevision: c.revision, reason: "ok" });

    // Pre-development, non-baseline changes notify but do not create ack assignments.
    const noAcks = await db.select().from(acknowledgement).where(eq(acknowledgement.changeRequestId, cr.id));
    expect(noAcks).toHaveLength(0);

    await markDevelopmentStarted(db, t.frontend, r.requirementId);
    const cr3 = await proposeChange(db, t.product, { requirementId: r.requirementId, kind: "requirement" });
    const d3 = await getCr(cr3.id);
    await updateProposal(db, t.product, cr3.id, d3.revision, { notes: "Clarified rounding.", reason: "QA question", track: "lightweight" });
    const c3 = await getCr(cr3.id);
    await acceptChange(db, t.product, cr3.id, { expectedRevision: c3.revision, reason: "ok" });

    const qaAcks = await db
      .select()
      .from(acknowledgement)
      .where(eq(acknowledgement.userId, t.qa.id))
      .then((rows) => rows.filter((a) => a.changeRequestId === baselineCr || a.changeRequestId === cr3.id));
    const byCr = Object.fromEntries(qaAcks.map((a) => [a.changeRequestId, a.acknowledgedAt]));
    expect(byCr[baselineCr]).toBeInstanceOf(Date);
    expect(byCr[cr3.id]).toBeNull(); // acknowledging v1 does not count for v3
  });

  it("deferring a change leaves the agreed baseline untouched", async () => {
    const r = await newBaselinedRequirement();
    const before = await getReq(r.requirementId);
    const cr = await proposeChange(db, t.ux, { requirementId: r.requirementId, kind: "design" });
    const d = await getCr(cr.id);
    await updateProposal(db, t.ux, cr.id, d.revision, { designRefs: [figma("v7")], reason: "New layout", affectedTeams: ["frontend"] });
    await submitForReview(db, t.ux, cr.id);
    await rejects(deferChange(db, t.ux, cr.id, { reason: "not owner" }), "forbidden");
    await deferChange(db, t.product, cr.id, { reason: "After launch" });

    const after = await getReq(r.requirementId);
    expect(after.currentVersionId).toBe(before.currentVersionId);
    expect((await getCr(cr.id)).status).toBe("deferred");
    const versions = await db.select().from(requirementVersion).where(eq(requirementVersion.requirementId, r.requirementId));
    expect(versions).toHaveLength(1);
    // Decided change requests are frozen.
    await expect(db.update(changeRequest).set({ reason: "edit" }).where(eq(changeRequest.id, cr.id))).rejects.toThrow();
  });

  it("design change snapshots the Figma reference into the new version", async () => {
    const r = await newBaselinedRequirement();
    const cr = await proposeChange(db, t.ux, { requirementId: r.requirementId, kind: "design" });
    const d = await getCr(cr.id);
    const ref = figma("v3");
    await updateProposal(db, t.ux, cr.id, d.revision, { designRefs: [ref], reason: "Price input moved", track: "lightweight", affectedTeams: ["frontend"] });
    const c = await getCr(cr.id);
    const res = await acceptChange(db, t.product, cr.id, { expectedRevision: c.revision, reason: "ok" });
    const [v] = await db.select().from(requirementVersion).where(eq(requirementVersion.id, res.versionId));
    expect(v.designRefs).toEqual([ref]);
  });

  it("agrees a design kept outside Figma with its version", async () => {
    const r = await newBaselinedRequirement();
    const cr = await proposeChange(db, t.ux, { requirementId: r.requirementId, kind: "design" });
    const d = await getCr(cr.id);
    const ref = { ...figma("draft 2"), url: "https://claude.ai/public/artifacts/abc", label: "Pricing prototype" };
    await updateProposal(db, t.ux, cr.id, d.revision, { designRefs: [ref], reason: "Prototype replaces the mock", track: "lightweight", affectedTeams: ["frontend"] });
    const res = await acceptChange(db, t.product, cr.id, { expectedRevision: d.revision + 1, reason: "ok" });
    const [v] = await db.select().from(requirementVersion).where(eq(requirementVersion.id, res.versionId));
    expect(v.designRefs).toEqual([ref]);
  });

  it("rejects invalid design and ADO links", async () => {
    const r = await newBaselinedRequirement();
    const cr = await proposeChange(db, t.ux, { requirementId: r.requirementId, kind: "design" });
    await rejects(
      updateProposal(db, t.ux, cr.id, 1, { designRefs: [{ ...figma(), url: "https://www.figma.com@evil.example/design/x" }] }),
      "invalid",
    );
    await rejects(addWorkItem(db, t.backend, { requirementId: r.requirementId, url: "javascript:alert(1)", relation: "related" }), "invalid");
  });

  it("handles two concurrent accepts of the same proposal: exactly one wins", async () => {
    const r = await newBaselinedRequirement();
    await addStakeholder(db, t.product, r.requirementId, t.backend.id); // idempotent
    const cr = await proposeChange(db, t.product, { requirementId: r.requirementId, kind: "requirement" });
    const d = await getCr(cr.id);
    await updateProposal(db, t.product, cr.id, d.revision, { title: "Race", reason: "race", track: "lightweight" });
    const c = await getCr(cr.id);
    const results = await Promise.allSettled([
      acceptChange(db, t.product, cr.id, { expectedRevision: c.revision, reason: "a" }),
      acceptChange(db, t.product, cr.id, { expectedRevision: c.revision, reason: "b" }),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect((failed.reason as AppError).code).toBe("conflict");
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(requirementVersion)
      .where(eq(requirementVersion.requirementId, r.requirementId));
    expect(n).toBe(2);
  });
});
