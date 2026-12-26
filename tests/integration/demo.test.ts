import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { account, decision, organization, project, requirement, reworkIncident, session, usageCount, user } from "@/db/schema";
import { type Actor, AppError } from "@/features/access";
import { createUser, setUserRoles } from "@/features/admin/service";
import { acceptChange, acknowledgeChange } from "@/features/change-requests/service";
import { getChangePage } from "@/features/change-requests/queries";
import { createDemo, demoPeople, demoPerson, newDemo } from "@/features/demo/service";
import { getInbox } from "@/features/notifications/queries";
import { getRequirementPage, listRequirements } from "@/features/requirements/queries";
import { hasDb, makeTeam, testDb } from "./fixtures";

vi.hoisted(() => {
  process.env.AUTH_PASSWORD_LOGIN = "true";
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  process.env.BETTER_AUTH_SECRET = "integration-tests-only-not-a-real-secret-000";
});

const refusal = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof AppError ? e.code : Promise.reject(e)));

describe.skipIf(!hasDb)("the demo", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  let demo: Awaited<ReturnType<typeof createDemo>>;
  let who: Record<"Bo" | "Priya" | "Quinn" | "Admin", Actor>;

  const byName = (d: typeof demo) => Object.fromEntries(d.people.map((p) => [p.name, p])) as typeof who;
  beforeAll(async () => {
    demo = await createDemo(db);
    who = byName(demo);
  });
  afterAll(() => pool?.end());

  it("has four people without passwords and nobody's real address", async () => {
    expect(demo.people.map((p) => [p.name, p.roles, p.orgKind])).toEqual([
      ["Bo", ["backend"], "demo"],
      ["Priya", ["product"], "demo"],
      ["Quinn", ["qa"], "demo"],
      ["Admin", ["admin"], "demo"],
    ]);
    const ids = demo.people.map((p) => p.id);
    expect(await db.select().from(account).where(inArray(account.userId, ids))).toEqual([]);
    for (const u of await db.select().from(user).where(eq(user.orgId, demo.orgId))) expect(u.email).toMatch(/@demo\.align\.test$/);
  });

  it("has five requirements, a decision and rework, numbered from 1", async () => {
    const rows = await listRequirements(who.Admin);
    expect(rows.map((r) => [r.number, r.status, r.version]).sort()).toEqual([
      [1, "in_development", 2],
      [2, "agreed", 1],
      [3, "in_development", 1],
      [4, "in_development", 1],
      [5, "draft", null],
    ]);
    const [p] = await db.select().from(project).where(eq(project.orgId, demo.orgId));
    expect(await db.select().from(decision).where(eq(decision.projectId, p.id))).toHaveLength(1);
    expect(await db.select().from(reworkIncident).where(eq(reworkIncident.projectId, p.id))).toHaveLength(1);
  });

  it("gives Bo the refund change to acknowledge, word for word, and one impact to assess", async () => {
    const inbox = await getInbox(who.Bo);
    expect(inbox.acks).toHaveLength(1);
    expect(inbox.acks[0]).toMatchObject({ requirementNumber: 1, version: 2, unread: true });
    const words = JSON.stringify(inbox.acks[0].change!.parts);
    expect(words).toContain('{"op":"del","text":"7"}');
    expect(words).toContain('{"op":"add","text":"14"}');
    expect(inbox.needImpact.map((c) => c.requirementNumber)).toEqual([4]);
    expect(inbox.questions).toEqual([]);
  });

  it("gives Quinn the same change and a question from Priya", async () => {
    const inbox = await getInbox(who.Quinn);
    expect(inbox.acks.map((a) => a.requirementNumber)).toEqual([1]);
    expect(inbox.questions).toMatchObject([{ authorName: "Priya" }]);
    expect(inbox.needImpact).toEqual([]);
  });

  it("points only to example.com", async () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const text = JSON.stringify(await getRequirementPage(who.Admin, n), (_, v: unknown) => (v instanceof Map ? [...v] : v));
      for (const [url] of text.matchAll(/https?:\/\/[^/"]+/g)) expect(url).toBe("https://example.com");
    }
  });

  it("lets a visitor act as each person, and shares nothing with another visitor's copy", async () => {
    const other = await createDemo(db);
    const theirs = byName(other);
    const before = JSON.stringify(await getInbox(theirs.Priya));

    const ready = (await getInbox(who.Priya)).toDecide.find((c) => c.requirementNumber === 3)!;
    const change = (await getChangePage(who.Priya, ready.crNumber))!;
    expect(change.missingImpact).toEqual([]);
    expect(change.impacts.map((i) => i.estimatedHours).every((h) => h! > 0)).toBe(true);
    await acceptChange(db, who.Priya, change.cr.id, { expectedRevision: change.cr.revision, reason: "Go" });
    const refund = (await getInbox(who.Bo)).acks.find((a) => a.requirementNumber === 1)!;
    await acknowledgeChange(db, who.Bo, refund.crId);

    expect(JSON.stringify(await getInbox(theirs.Priya))).toBe(before);
    expect((await getInbox(theirs.Bo)).acks).toHaveLength(1);
    expect(await refusal(acknowledgeChange(db, theirs.Bo, refund.crId))).toBe("not_found");
  });

  it("switches only between people of the same demo who still have a role", async () => {
    expect((await demoPerson(db, who.Bo, who.Admin.id)).roles).toEqual(["admin"]);
    const other = byName(await createDemo(db));
    expect(await refusal(demoPerson(db, who.Bo, other.Admin.id))).toBe("not_found");
    expect(await refusal(demoPerson(db, who.Bo, "nobody"))).toBe("not_found");
    const team = await makeTeam(db); // a private organization
    expect(await refusal(demoPerson(db, team.backend, team.product.id))).toBe("not_found");
    expect(await refusal(demoPerson(db, who.Bo, team.product.id))).toBe("not_found");

    const added = await createUser(db, who.Admin, { name: "Uma", roles: ["ux"] });
    await setUserRoles(db, who.Admin, who.Quinn.id, []);
    expect(await refusal(demoPerson(db, who.Bo, who.Quinn.id))).toBe("not_found");
    expect((await demoPeople(db, who.Bo)).map((p) => [p.name, p.title, p.canOpen])).toEqual([
      ["Bo", "backend developer", true],
      ["Priya", "product owner", true],
      ["Quinn", "no access", false],
      ["Uma", "designer", true],
      ["Admin", "administrator", true],
    ]);
    expect((await demoPerson(db, who.Bo, added)).name).toBe("Uma");
  });

  describe("limits on new copies", () => {
    beforeEach(() => db.delete(usageCount).where(like(usageCount.key, "demo:%")));
    afterAll(async () => {
      delete process.env.DEMO_DAILY_LIMIT;
      await db.delete(usageCount).where(like(usageCount.key, "demo:%"));
    });

    it("stops one address after ten an hour, without making another copy", async () => {
      const day = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000);
      const first = await newDemo(db, "198.51.100.7");
      expect(first).toHaveProperty("people");
      const [row] = await db.select().from(usageCount).where(like(usageCount.key, "demo:address:%"));
      expect(row.windowStart).toEqual(day);
      expect(row.key).not.toContain("198.51");
      await db.update(usageCount).set({ count: 10 }).where(eq(usageCount.key, row.key));
      const n = (await db.select().from(organization)).length;
      expect(await newDemo(db, "198.51.100.7")).toEqual({ full: "hour" });
      expect((await db.select().from(organization)).length).toBe(n);
      expect(await newDemo(db, "198.51.100.8")).toHaveProperty("people");
    });

    it("stops everyone at the daily limit, which is a setting", async () => {
      process.env.DEMO_DAILY_LIMIT = "1";
      expect(await newDemo(db, null)).toHaveProperty("people");
      expect(await newDemo(db, null)).toEqual({ full: "day" });
      expect(await newDemo(db, "198.51.100.9")).toEqual({ full: "day" });
      process.env.DEMO_DAILY_LIMIT = "2";
      expect(await newDemo(db, null)).toHaveProperty("people");
    });
  });

  it("starts a session only from inside the app: no web address does it", async () => {
    const { auth } = await import("@/lib/auth");
    for (const path of ["/start-session", "/startSession", "/start-session/", "/api/start-session"]) {
      const res = await auth.handler(
        new Request(`http://localhost:3000/api/auth${path}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:3000" },
          body: JSON.stringify({ userId: who.Bo.id }),
        }),
      );
      expect(res.status, path).toBe(404);
    }
    const res = await auth.api.startSession({ body: { userId: who.Bo.id }, headers: new Headers(), asResponse: true });
    const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    expect((await auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id).toBe(who.Bo.id);

    // Switching ends the earlier session, so copies of it do not pile up.
    await auth.api.startSession({ body: { userId: who.Admin.id }, headers: new Headers({ cookie }), asResponse: true });
    expect(await db.select().from(session).where(eq(session.userId, who.Bo.id))).toEqual([]);
    expect(await db.select().from(session).where(eq(session.userId, who.Admin.id))).toHaveLength(1);
  });

  it("does not let a demo person sign in with a password", async () => {
    const { auth } = await import("@/lib/auth");
    const res = await auth.api.signInEmail({ body: { email: who.Bo.email, password: "any-password-000" }, asResponse: true });
    expect(res.status).toBe(401);
  });

  it("leaves the requirement table clean when nothing was started", async () => {
    expect(await db.select().from(requirement).where(eq(requirement.orgId, demo.orgId))).toHaveLength(5);
  });
});
