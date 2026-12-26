import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { account, aiFinding, organization, session, user, userRole } from "@/db/schema";
import { type Actor, AppError } from "@/features/access";
import * as admin from "@/features/admin/service";
import { getMembersAdmin } from "@/features/admin/queries";
import * as ai from "@/features/ai-review/service";
import * as changes from "@/features/change-requests/service";
import { getChangePage, listChangeRequests } from "@/features/change-requests/queries";
import * as discussions from "@/features/discussions/service";
import { listDecisions } from "@/features/discussions/queries";
import { getMetrics, reworkFormOptions } from "@/features/metrics/queries";
import { getInbox, unreadCount } from "@/features/notifications/queries";
import * as organizations from "@/features/organizations/service";
import { getProjectPage, listProjects } from "@/features/projects/queries";
import * as requirements from "@/features/requirements/service";
import { getRequirementPage, listRequirements } from "@/features/requirements/queries";
import * as rework from "@/features/rework/service";
import { figma, hasDb, makeOrg, makeTeam, makeUser, testDb } from "./fixtures";

const outcome = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  if (e === null) return "done";
  if (e instanceof AppError) return `${e.code}: ${e.message}`;
  throw e;
};

const reviewer: ai.Reviewer = {
  model: "test",
  review: async () => [{ category: "ambiguity", severity: "low", relatedRequirement: null, description: "Which day?", suggestion: "Name it." }],
};

describe.skipIf(!hasDb)("one organization cannot reach another", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  type Side = Awaited<ReturnType<typeof makeSide>>;
  let a: Side;
  let b: Side;

  /** An organization with something of everything in it. Both sides get the same key, numbers and texts, apart from a mark. */
  async function makeSide(mark: string) {
    const org = await makeOrg(db);
    const team = await makeTeam(db, org);
    const boss = await makeUser(db, `Ada${mark}`, ["admin"], org);
    const proj = await admin.createProject(db, boss, { key: "SAME", name: `Events ${mark}`, ownerId: team.product.id });
    for (const m of [team.backend, team.qa]) await admin.setProjectMember(db, boss, proj.id, m.id, true);
    const feat = await admin.createFeature(db, team.product, { projectId: proj.id, name: `Workshops ${mark}` });
    const make = (title: string) =>
      requirements.createRequirement(db, team.product, {
        projectId: proj.id,
        featureId: feat.id,
        title: `${title} ${mark}`,
        businessRule: "Full refund up to 7 days before.",
        criteria: ["Shown before cancelling"],
        stakeholderIds: [team.backend.id, team.qa.id],
      });
    const req = await make("Refunds");
    await changes.acceptChange(db, team.product, req.changeRequestId, { expectedRevision: 1, reason: "ok" });
    const draft = await make("Reminders");
    const wi = await requirements.addWorkItem(db, team.product, { requirementId: req.requirementId, url: "https://dev.azure.com/contoso/E/_workitems/edit/7", relation: "implements" });
    await requirements.addDependency(db, team.product, req.requirementId, String(draft.number));
    await requirements.markDevelopmentStarted(db, team.backend, req.requirementId);
    const open = await changes.proposeChange(db, team.product, { requirementId: req.requirementId, kind: "requirement" });
    await changes.updateProposal(db, team.product, open.id, 1, { businessRule: `Full refund up to 14 days before. ${mark}`, reason: "Finance", affectedTeams: ["backend", "qa"], designRefs: [figma()] });
    await changes.submitForReview(db, team.product, open.id);
    const question = await discussions.createDiscussion(db, team.product, { requirementId: req.requirementId, body: `Which card? ${mark}`, assigneeId: team.backend.id });
    const review = await ai.runAiReview(db, team.product, draft.requirementId, reviewer);
    const [finding] = await db.select().from(aiFinding).where(eq(aiFinding.reviewId, review.reviewId));
    const decision = await discussions.recordDecision(db, team.product, { projectId: proj.id, description: `By card ${mark}`, reason: "Simplest", requirementIds: [req.requirementId] });
    await rework.recordReworkIncident(db, team.backend, { projectId: proj.id, featureId: feat.id, category: "other", team: "backend", description: `Again ${mark}`, reason: "Late", hours: 2, occurredOn: "2026-12-01" });
    return { mark, org, team, boss, proj, feat, req, draft, wi, open, question, finding, decision };
  }

  beforeAll(async () => {
    a = await makeSide("Alpha");
    b = await makeSide("Bravo");
  });
  afterAll(() => pool?.end());

  /** The ids an attacker would put in a form: those of the other organization, or ids that mean nothing. */
  const idsOf = (s: Side) => ({
    person: s.team.backend.id,
    project: s.proj.id,
    feature: s.feat.id,
    requirement: s.req.requirementId,
    draft: s.draft.requirementId,
    change: s.open.id,
    baseline: s.req.changeRequestId,
    workItem: s.wi.id,
    question: s.question.id,
    finding: s.finding.id,
  });
  type Ids = ReturnType<typeof idsOf>;
  const nothing = Object.fromEntries(["person", "project", "feature", "requirement", "draft", "change", "baseline", "workItem", "question", "finding"].map((k) => [k, randomUUID()])) as Ids;

  const words = { title: "T", businessRule: "R", criteria: ["C"] };
  const attacks: Record<string, (me: Actor, id: Ids) => Promise<unknown>[]> = {
    setUserRoles: (me, id) => [admin.setUserRoles(db, me, id.person, ["admin"]), admin.setUserRoles(db, me, id.person, [])],
    revokeSessions: (me, id) => [admin.revokeSessions(db, me, id.person)],
    createProject: (me, id) => [admin.createProject(db, me, { key: "EVIL", name: "X", ownerId: id.person })],
    setProjectMember: (me, id) => [
      admin.setProjectMember(db, me, id.project, me.id, true),
      admin.setProjectMember(db, me, id.project, id.person, false),
      admin.setProjectMember(db, me, a.proj.id, id.person, true),
      admin.setProjectMember(db, me, a.proj.id, id.person, false),
    ],
    createFeature: (me, id) => [admin.createFeature(db, me, { projectId: id.project, name: "X" })],
    loadRequirement: (me, id) => [requirements.loadRequirement(db, me, id.requirement)],
    createRequirement: (me, id) => [
      requirements.createRequirement(db, me, { projectId: id.project, featureId: id.feature, ...words }),
      requirements.createRequirement(db, me, { projectId: a.proj.id, featureId: id.feature, ...words }),
      requirements.createRequirement(db, a.team.product, { projectId: a.proj.id, featureId: a.feat.id, ...words, ownerId: id.person }),
      requirements.createRequirement(db, a.team.product, { projectId: a.proj.id, featureId: a.feat.id, ...words, stakeholderIds: [id.person] }),
    ],
    markDevelopmentStarted: (me, id) => [requirements.markDevelopmentStarted(db, me, id.requirement)],
    setRequirementStatus: (me, id) => [requirements.setRequirementStatus(db, me, id.requirement, "done")],
    addStakeholder: (me, id) => [requirements.addStakeholder(db, me, id.requirement, me.id), requirements.addStakeholder(db, me, a.req.requirementId, id.person)],
    removeStakeholder: (me, id) => [requirements.removeStakeholder(db, me, id.requirement, id.person)],
    addWorkItem: (me, id) => [requirements.addWorkItem(db, me, { requirementId: id.requirement, url: "https://dev.azure.com/x/E/_workitems/edit/9", relation: "tests" })],
    removeWorkItem: (me, id) => [requirements.removeWorkItem(db, me, id.workItem)],
    addDependency: (me, id) => [requirements.addDependency(db, me, id.requirement, "2")],
    removeDependency: (me, id) => [requirements.removeDependency(db, me, id.requirement, id.draft)],
    proposeChange: (me, id) => [changes.proposeChange(db, me, { requirementId: id.requirement, kind: "requirement" })],
    updateProposal: (me, id) => [changes.updateProposal(db, me, id.change, 2, { title: "Taken over" })],
    submitForReview: (me, id) => [changes.submitForReview(db, me, id.change)],
    recordImpact: (me, id) => [changes.recordImpact(db, { ...me, roles: [...me.roles, "backend"] }, id.change, { team: "backend", summary: "X" })],
    acceptChange: (me, id) => [changes.acceptChange(db, me, id.change, { expectedRevision: 2, reason: "X" })],
    deferChange: (me, id) => [changes.deferChange(db, me, id.change, { reason: "X" })],
    withdrawChange: (me, id) => [changes.withdrawChange(db, me, id.change)],
    acknowledgeChange: (me, id) => [changes.acknowledgeChange(db, me, id.baseline)],
    createDiscussion: (me, id) => [
      discussions.createDiscussion(db, me, { requirementId: id.requirement, body: "X" }),
      discussions.createDiscussion(db, me, { requirementId: a.req.requirementId, body: "X", assigneeId: id.person }),
    ],
    replyToDiscussion: (me, id) => [discussions.replyToDiscussion(db, me, id.question, { body: "X" })],
    setDiscussionResolved: (me, id) => [discussions.setDiscussionResolved(db, me, id.question, true)],
    recordDecision: (me, id) => [
      discussions.recordDecision(db, me, { projectId: id.project, description: "X", reason: "X", requirementIds: [id.requirement] }),
      discussions.recordDecision(db, me, { projectId: a.proj.id, description: "X", reason: "X", requirementIds: [id.requirement] }),
      discussions.recordDecision(db, me, { projectId: a.proj.id, description: "X", reason: "X", requirementIds: [a.req.requirementId], discussionId: id.question }),
      discussions.recordDecision(db, me, { projectId: a.proj.id, description: "X", reason: "X", requirementIds: [a.req.requirementId], changeRequestId: id.change }),
    ],
    runAiReview: (me, id) => [ai.runAiReview(db, me, id.requirement, reviewer)],
    dismissFinding: (me, id) => [ai.dismissFinding(db, me, id.finding)],
    convertFindingToDiscussion: (me, id) => [ai.convertFindingToDiscussion(db, me, id.finding)],
    recordReworkIncident: (me, id) => {
      const row = { category: "other" as const, team: "backend" as const, description: "X", reason: "X", hours: 1, occurredOn: "2026-12-01" };
      return [
        rework.recordReworkIncident(db, me, { ...row, projectId: id.project, featureId: id.feature }),
        rework.recordReworkIncident(db, me, { ...row, projectId: a.proj.id, featureId: id.feature }),
        rework.recordReworkIncident(db, me, { ...row, projectId: a.proj.id, featureId: a.feat.id, requirementId: id.requirement }),
      ];
    },
  };

  /** Exported by the services, but takes no id of anything in an organization. */
  const HARMLESS = ["createUser", "createOrganization", "nextNumber", "renameOrganization", "demoEmail", "developmentStarted", "crHref"];

  it("tries every function the services offer", () => {
    const offered = [admin, requirements, changes, discussions, ai, rework, organizations].flatMap((m) =>
      Object.entries(m)
        .filter(([, v]) => typeof v === "function")
        .map(([k]) => k),
    );
    expect(offered.filter((f) => !HARMLESS.includes(f) && !(f in attacks))).toEqual([]);
  });

  /** Every row of an organization that somebody could have changed, as text. */
  async function everythingIn(s: Side) {
    const inOrg = sql`select id from project where org_id = ${s.org.id}`;
    const parts = [
      sql`select u.*, (select array_agg(role order by role) from user_role r where r.user_id = u.id) roles from "user" u where org_id = ${s.org.id} order by id`,
      sql`select * from session where user_id in (select id from "user" where org_id = ${s.org.id})`,
      sql`select * from organization where id = ${s.org.id}`,
      sql`select * from org_counter where org_id = ${s.org.id}`,
      ...["project_member", "feature", "requirement", "requirement_dependency", "change_request", "work_item_ref", "discussion", "decision", "rework_incident", "audit_event"].map(
        (t) => sql`select * from ${sql.identifier(t)} where project_id in (${inOrg})`,
      ),
      sql`select * from change_impact where change_request_id in (select id from change_request where project_id in (${inOrg}))`,
      sql`select * from acknowledgement where change_request_id in (select id from change_request where project_id in (${inOrg}))`,
      sql`select * from requirement_stakeholder where requirement_id in (select id from requirement where project_id in (${inOrg}))`,
      sql`select f.* from ai_finding f join ai_review r on r.id = f.review_id where r.requirement_id in (select id from requirement where project_id in (${inOrg}))`,
      sql`select * from notification where user_id in (select id from "user" where org_id = ${s.org.id})`,
    ];
    const out: string[] = [];
    for (const p of parts) out.push(...(await db.execute(p)).rows.map((r) => JSON.stringify(r)).sort());
    return out;
  }

  it("refuses every id of the other organization exactly like an id that does not exist", async () => {
    await db.insert(session).values({ id: randomUUID(), token: randomUUID(), userId: b.team.backend.id, expiresAt: new Date(Date.now() + 1e7) });
    const before = await everythingIn(b);
    expect(before.length).toBeGreaterThan(40);
    for (const me of [a.boss, a.team.product])
      for (const [name, run] of Object.entries(attacks)) {
        const theirs = await Promise.all(run(me, idsOf(b)).map(outcome));
        const unknown = await Promise.all(run(me, nothing).map(outcome));
        expect(theirs, `${name} as ${me.name}`).toEqual(unknown);
        for (const t of theirs) expect(t, `${name} as ${me.name}`).not.toBe("done");
      }
    expect(await everythingIn(b)).toEqual(before);
  });

  it("shows the admin and the members only their own organization, although keys and numbers are the same", async () => {
    expect([a.req.number, a.open.number, a.decision.number]).toEqual([b.req.number, b.open.number, b.decision.number]);
    for (const me of [a.boss, a.team.product, a.team.backend]) {
      const seen = {
        projects: await listProjects(me),
        project: await getProjectPage(me, "same"),
        requirements: await listRequirements(me),
        search: await listRequirements(me, { q: `REQ-${b.req.number}` }),
        text: await listRequirements(me, { q: "Bravo" }),
        inProject: await listRequirements(me, { projectId: b.proj.id }),
        inFeature: await listRequirements(me, { featureId: b.feat.id }),
        requirement: await getRequirementPage(me, b.req.number),
        changes: await listChangeRequests(me),
        changesInProject: await listChangeRequests(me, { projectId: b.proj.id }),
        change: await getChangePage(me, b.open.number),
        decisions: await listDecisions(me),
        metrics: await getMetrics(me),
        metricsOfProject: await getMetrics(me, b.proj.id),
        features: await reworkFormOptions(me),
        inbox: await getInbox(me),
        ...(me === a.boss ? { members: await getMembersAdmin(me) } : {}),
      };
      const text = JSON.stringify(seen, (_, v: unknown) => (v instanceof Map ? [...v] : v));
      expect(text).toContain("Alpha");
      expect(text).not.toContain("Bravo");
      for (const id of [b.org.id, b.proj.id, ...b.team.members.map((m) => m.id)]) expect(text).not.toContain(id);
      expect(seen.projects.filter((p) => p.key === "SAME")).toHaveLength(1);
      expect(seen.requirement!.req.id).toBe(a.req.requirementId);
      expect(seen.change!.cr.id).toBe(a.open.id);
      expect(seen.search.map((r) => r.id)).toEqual([a.req.requirementId]);
      expect([seen.text, seen.inProject, seen.inFeature, seen.changesInProject]).toEqual([[], [], [], []]);
      expect(seen.metricsOfProject.rework).toEqual([]);
    }
    // Bo of Alpha is asked about Alpha's change, in Alpha's words.
    const inbox = await getInbox(a.team.backend);
    expect(JSON.stringify(inbox.needImpact.map((c) => c.change))).toContain("Alpha");
    expect(await unreadCount(a.team.backend)).toBe(await unreadCount(b.team.backend));
  });

  it("lists only the admin's own people", async () => {
    const { users, projects } = await getMembersAdmin(a.boss);
    const orgs = await db.selectDistinct({ id: user.orgId }).from(user).where(inArray(user.id, users.map((u) => u.id)));
    expect(orgs).toEqual([{ id: a.org.id }]);
    expect(users).toHaveLength(7);
    expect(projects.map((p) => p.orgId)).toEqual([a.org.id, a.org.id]);
  });

  it("always keeps an admin, also when two admins remove each other at the same moment", async () => {
    for (let i = 0; i < 5; i++) {
      const org = await makeOrg(db);
      const [x, y] = [await makeUser(db, "Ada", ["admin"], org), await makeUser(db, "Ben", ["admin"], org)];
      const results = await Promise.all([outcome(admin.setUserRoles(db, x, y.id, ["qa"])), outcome(admin.setUserRoles(db, y, x.id, ["qa"]))]);
      expect(results.filter((r) => r === "done")).toHaveLength(1);
      const admins = await db.select().from(userRole).innerJoin(user, eq(user.id, userRole.userId)).where(sql`${user.orgId} = ${org.id} and ${userRole.role} = 'admin'`);
      expect(admins).toHaveLength(1);
    }
  });

  it("lets an admin rename only their own organization", async () => {
    await organizations.renameOrganization(db, a.boss, "  Alpha Events  ");
    const name = async (s: Side) => (await db.select().from(organization).where(eq(organization.id, s.org.id)))[0].name;
    expect(await name(a)).toBe("Alpha Events");
    expect(await name(b)).toBe(b.org.name);
    expect(await outcome(organizations.renameOrganization(db, a.team.product, "Mine"))).toMatch(/^forbidden/);
    expect(await outcome(organizations.renameOrganization(db, a.boss, "   "))).toMatch(/^invalid/);
  });

  it("gives people added in a demo a made-up address and no password", async () => {
    const org = await makeOrg(db, "demo");
    const boss = await makeUser(db, "Ada", ["admin"], org);
    const id = await admin.createUser(db, boss, { name: "Real Person", email: "someone@company.com", password: "a-long-password-1", roles: ["ux"] });
    const [added] = await db.select().from(user).where(eq(user.id, id));
    expect(added.email).toMatch(/^[a-z0-9-]+@demo\.align\.test$/);
    expect(await db.select().from(account).where(eq(account.userId, id))).toEqual([]);
    for (let n = 3; n <= 12; n++) await admin.createUser(db, boss, { name: `Person ${n}`, roles: ["qa"] });
    expect(await outcome(admin.createUser(db, boss, { name: "One too many", roles: ["qa"] }))).toBe("invalid: A demo can have up to 12 people.");
  });

  it("limits the people of an organization that signed up, and needs an address outside demos", async () => {
    const org = await makeOrg(db, "signup");
    const boss = await makeUser(db, "Ada", ["admin"], org);
    await db.insert(user).values(Array.from({ length: 48 }, (_, i) => ({ id: randomUUID(), orgId: org.id, name: `P${i}`, email: `p${i}-${randomUUID()}@example.test` })));
    const add = (n: number) => admin.createUser(db, boss, { name: "New", email: `new${n}-${randomUUID()}@example.test`, roles: [] });
    // Two at once with one place left.
    expect((await Promise.all([outcome(add(1)), outcome(add(2))])).sort()).toEqual(["done", "invalid: An organization can have up to 50 people here."]);
    expect(await outcome(admin.createUser(db, a.boss, { name: "No address", roles: [] }))).toMatch(/^invalid/);
  });
});
