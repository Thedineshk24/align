import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acknowledgement, changeRequest, feature, project, projectMember, requirementStakeholder } from "@/db/schema";
import { AppError } from "@/features/access";
import { setProjectMember } from "@/features/admin/service";
import { getChangePage } from "@/features/change-requests/queries";
import { acceptChange, deferChange, proposeChange, recordImpact, updateProposal } from "@/features/change-requests/service";
import { getInbox, unreadCount } from "@/features/notifications/queries";
import { createRequirement, markDevelopmentStarted, setRequirementStatus } from "@/features/requirements/service";
import { hasDb, makeTeam, makeUser, testDb } from "./fixtures";

const refusal = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e, "expected the server to refuse").toBeInstanceOf(AppError);
  return (e as AppError).message;
};

describe.skipIf(!hasDb)("safeguards", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  type Team = Awaited<ReturnType<typeof makeTeam>> & { admin: Awaited<ReturnType<typeof makeUser>> };
  let t: Team;

  const freshTeam = async (): Promise<Team> => ({ ...(await makeTeam(db)), admin: await makeUser(db, "Ada", ["admin"]) });
  beforeAll(async () => {
    t = await freshTeam();
  });
  afterAll(() => pool?.end());

  const getCr = async (id: string) => (await db.select().from(changeRequest).where(eq(changeRequest.id, id)))[0];
  const pendingAcks = (userId: string) =>
    db.select().from(acknowledgement).where(and(eq(acknowledgement.userId, userId), isNull(acknowledgement.acknowledgedAt)));

  async function agreed(team: Team, where = { projectId: team.project.id, featureId: team.feature.id }) {
    const r = await createRequirement(db, team.product, {
      ...where,
      title: "Workshop price validation",
      businessRule: "Workshop ticket price must be greater than zero.",
      criteria: ["Zero price is rejected."],
      stakeholderIds: [team.backend.id, team.qa.id],
    });
    const cr = await getCr(r.changeRequestId);
    await acceptChange(db, team.product, cr.id, { expectedRevision: cr.revision, reason: "Agreed" });
    return r;
  }

  async function proposal(team: Team, requirementId: string) {
    const p = await proposeChange(db, team.product, { requirementId, kind: "requirement" });
    const cr = await updateProposal(db, team.product, p.id, 1, {
      businessRule: "Workshop ticket price must be at least the venue minimum.",
      reason: "Venues set a minimum",
      affectedTeams: ["backend", "qa"],
      track: "standard",
    });
    return cr;
  }

  describe("a requirement marked done", () => {
    async function done() {
      const r = await agreed(t);
      await markDevelopmentStarted(db, t.backend, r.requirementId);
      await setRequirementStatus(db, t.product, r.requirementId, "done");
      return r;
    }

    it("still needs impact reviews and acknowledgements for a change", async () => {
      const r = await done();
      const cr = await proposal(t, r.requirementId);
      expect((await getChangePage(t.product, cr.number))!.missingImpact.sort()).toEqual(["backend", "qa"]);
      expect(await refusal(acceptChange(db, t.product, cr.id, { expectedRevision: cr.revision, reason: "ok" }))).toMatch(/Impact review missing/);

      await recordImpact(db, t.backend, cr.id, { team: "backend", summary: "New check" });
      await recordImpact(db, t.qa, cr.id, { team: "qa", summary: "New cases" });
      await acceptChange(db, t.product, cr.id, { expectedRevision: cr.revision, reason: "ok" });
      expect((await getCr(cr.id)).afterDevStart).toBe(true);
      const acks = await db.select().from(acknowledgement).where(eq(acknowledgement.changeRequestId, cr.id));
      expect(acks.map((a) => a.userId).sort()).toEqual([t.backend.id, t.qa.id].sort());
    });

    it("counts a deferred change as raised after development started", async () => {
      const r = await done();
      const cr = await proposal(t, r.requirementId);
      await deferChange(db, t.product, cr.id, { reason: "Next release" });
      expect((await getCr(cr.id)).afterDevStart).toBe(true);
    });
  });

  describe("a person removed from a project", () => {
    it("is no longer asked for anything, and sees none of its updates", async () => {
      const team = await freshTeam();
      const r = await agreed(team);
      await markDevelopmentStarted(db, team.backend, r.requirementId);
      expect(await pendingAcks(team.qa.id)).toHaveLength(1);
      expect(await unreadCount(team.qa)).toBeGreaterThan(0);

      await setProjectMember(db, team.admin, team.project.id, team.qa.id, false);
      expect(await pendingAcks(team.qa.id)).toHaveLength(0);
      expect(await unreadCount(team.qa)).toBe(0);

      const cr = await proposal(team, r.requirementId);
      await recordImpact(db, team.backend, cr.id, { team: "backend", summary: "New check" });
      await updateProposal(db, team.product, cr.id, cr.revision, { track: "lightweight" });
      await acceptChange(db, team.product, cr.id, { expectedRevision: cr.revision + 1, reason: "ok" });
      const acks = await db.select().from(acknowledgement).where(eq(acknowledgement.changeRequestId, cr.id));
      expect(acks.map((a) => a.userId)).toEqual([team.backend.id]);
      expect(await unreadCount(team.qa)).toBe(0);
      expect((await getInbox(team.qa)).notes).toEqual([]);
      // Everyone else still hears about it.
      expect((await getInbox(team.backend)).acks.some((a) => a.crNumber === cr.number)).toBe(true);
    });

    it("is not asked even if they left while still listed as a stakeholder", async () => {
      const team = await freshTeam();
      const r = await agreed(team);
      await markDevelopmentStarted(db, team.backend, r.requirementId);
      await db.delete(projectMember).where(and(eq(projectMember.projectId, team.project.id), eq(projectMember.userId, team.qa.id)));
      const cr = await proposal(team, r.requirementId);
      await updateProposal(db, team.product, cr.id, cr.revision, { track: "lightweight" });
      await acceptChange(db, team.product, cr.id, { expectedRevision: cr.revision + 1, reason: "ok" });
      const acks = await db.select().from(acknowledgement).where(eq(acknowledgement.changeRequestId, cr.id));
      expect(acks.map((a) => a.userId)).toEqual([team.backend.id]);
    });

    it("keeps their work in other projects, and what they already acknowledged", async () => {
      const team = await freshTeam();
      const [other] = await db
        .insert(project)
        .values({ key: `O${crypto.randomUUID().slice(0, 6).toUpperCase()}`, name: "Other (test)", ownerId: team.product.id, orgId: team.org.id })
        .returning();
      await db.insert(projectMember).values([team.product, team.backend, team.qa].map((m) => ({ projectId: other.id, userId: m.id, orgId: team.org.id })));
      const [f] = await db.insert(feature).values({ projectId: other.id, name: "Rooms" }).returning();
      const here = await agreed(team);
      const read = await agreed(team);
      const there = await agreed(team, { projectId: other.id, featureId: f.id });
      await db
        .update(acknowledgement)
        .set({ acknowledgedAt: new Date() })
        .where(and(eq(acknowledgement.changeRequestId, read.changeRequestId), eq(acknowledgement.userId, team.qa.id)));

      await setProjectMember(db, team.admin, team.project.id, team.qa.id, false);
      const mine = await db.select().from(acknowledgement).where(eq(acknowledgement.userId, team.qa.id));
      expect(mine.map((a) => a.changeRequestId).sort()).toEqual([read.changeRequestId, there.changeRequestId].sort());
      const stakes = await db.select().from(requirementStakeholder).where(eq(requirementStakeholder.userId, team.qa.id));
      expect(stakes.map((s) => s.requirementId)).toEqual([there.requirementId]);
      expect(stakes.some((s) => s.requirementId === here.requirementId)).toBe(false);
      expect((await getInbox(team.qa)).acks.map((a) => a.crNumber)).toEqual([there.changeRequestNumber]);
    });
  });

  describe("a new requirement", () => {
    const create = (over: { title?: string; businessRule?: string; notes?: string; criteria?: string[] }) =>
      createRequirement(db, t.product, {
        projectId: t.project.id,
        featureId: t.feature.id,
        title: "Limits",
        businessRule: "Rule",
        criteria: ["One"],
        ...over,
      });

    it("is held to the same limits as later edits, in plain words", async () => {
      expect(await refusal(create({ criteria: Array.from({ length: 51 }, (_, i) => `Criterion ${i}`) }))).toBe("Use at most 50 acceptance criteria.");
      expect(await refusal(create({ criteria: ["x".repeat(1001)] }))).toBe("Each acceptance criterion can have at most 1000 characters.");
      expect(await refusal(create({ title: "x".repeat(201) }))).toBe("The title can have at most 200 characters.");
      expect(await refusal(create({ businessRule: "x".repeat(5001) }))).toBe("The business rule can have at most 5000 characters.");
      expect(await refusal(create({ notes: "x".repeat(10001) }))).toBe("The notes can have at most 10000 characters.");
      expect(await refusal(create({ criteria: [" ", ""] }))).toMatch(/at least one acceptance criterion/);
    });

    it("can be edited afterwards when it uses every allowed criterion", async () => {
      const r = await create({ criteria: Array.from({ length: 50 }, (_, i) => `Criterion ${i}`) });
      const cr = await getCr(r.changeRequestId);
      await updateProposal(db, t.product, cr.id, cr.revision, { title: "Edited", acceptanceCriteria: cr.acceptanceCriteria });
      expect((await getCr(cr.id)).title).toBe("Edited");
    });
  });
});
