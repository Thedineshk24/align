import { randomUUID } from "node:crypto";
import { eq, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { changeRequest, organization, usageCount, user } from "@/db/schema";
import { type Actor, AppError } from "@/features/access";
import { createFeature, createProject, createUser } from "@/features/admin/service";
import { runAiReview, type Reviewer } from "@/features/ai-review/service";
import { acceptChange, deferChange, updateProposal } from "@/features/change-requests/service";
import { newDemo } from "@/features/demo/service";
import { createOrganization } from "@/features/organizations/service";
import { signUpOrganization, signUpVisitor } from "@/features/organizations/signup";
import { addWorkItem, createRequirement } from "@/features/requirements/service";
import { hasDb, makeOrg, makeUser, testDb } from "./fixtures";

const session = vi.hoisted(() => ({ actor: null as unknown }));
vi.mock("@/lib/session", () => ({ requireActor: async () => session.actor }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const refusal = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof AppError ? e.message : Promise.reject(e)));

/** What one stranger could use up for everyone else. Each test is a problem that a review found by doing it. */
describe.skipIf(!hasDb)("strangers cannot use everything up", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  const keys = ["ai:%", "demo:%", "signup:%", "write:%", "people:%"];
  const clear = async () => {
    for (const k of keys) await db.delete(usageCount).where(like(usageCount.key, k));
  };
  beforeEach(async () => {
    vi.stubEnv("PUBLIC_SIGNUP", "true");
    vi.stubEnv("AUTH_PASSWORD_LOGIN", "true");
    vi.stubEnv("MICROSOFT_CLIENT_ID", "");
    vi.stubEnv("PUBLIC_STORAGE_MB", "");
    await clear();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    if (hasDb) await clear();
    await pool?.end();
  });

  const start = (windowMs: number) => new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const used = (key: string, count: number, windowMs: number) =>
    db.insert(usageCount).values({ key, windowStart: start(windowMs), count }).onConflictDoUpdate({ target: [usageCount.key, usageCount.windowStart], set: { count } });
  const count = async (key: string) => (await db.select().from(usageCount).where(eq(usageCount.key, key)))[0]?.count ?? 0;

  async function work(kind: "private" | "signup" | "demo") {
    const org = await makeOrg(db, kind);
    const boss = await makeUser(db, "Ada", ["admin", "product"], org);
    const p = await createProject(db, boss, { key: "AB", name: "AB", ownerId: boss.id });
    const f = await createFeature(db, boss, { projectId: p.id, name: "F" });
    const make = (over = {}) => createRequirement(db, boss, { projectId: p.id, featureId: f.id, title: "T", businessRule: "R", criteria: ["C"], ...over });
    return { org, boss, make };
  }

  describe("text", () => {
    let boss: Actor, cr: string, requirementId: string;
    beforeAll(async () => {
      const w = await work("private");
      boss = w.boss;
      const r = await w.make();
      requirementId = r.requirementId;
      const [row] = await db.select().from(changeRequest).where(eq(changeRequest.requirementId, requirementId));
      cr = row.id;
    });

    it("has a longest length for the reason of a decision", async () => {
      const long = "x".repeat(2001);
      expect(await refusal(acceptChange(db, boss, cr, { expectedRevision: 1, reason: long }))).toBe("The reason can have at most 2000 characters.");
      expect(await refusal(deferChange(db, boss, cr, { reason: long }))).toBe("The reason can have at most 2000 characters.");
      expect(await refusal(deferChange(db, boss, cr, { reason: "  " }))).toBe("Give a reason for deferring.");
    });

    it("has a longest length for every link", async () => {
      const tail = "a".repeat(2048);
      const ref = { id: randomUUID(), url: `https://example.com/${tail}`, label: "L" };
      expect(await refusal(updateProposal(db, boss, cr, 1, { designRefs: [ref] }))).toBe("A link can have at most 2048 characters.");
      expect(await refusal(updateProposal(db, boss, cr, 1, { designRefs: [{ ...ref, url: "https://example.com", screenshotUrl: ref.url }] }))).toBe("A link can have at most 2048 characters.");
      const url = `https://dev.azure.com/acme/${tail}/_workitems/edit/7`;
      expect(await refusal(addWorkItem(db, boss, { requirementId, url, relation: "implements" }))).toBe("A link can have at most 2048 characters.");
    });
  });

  it("keeps a requirement small in a demo and in an organization that signed up, not in a private one", async () => {
    const big = { notes: "n".repeat(10_000), criteria: Array.from({ length: 12 }, () => "c".repeat(1000)) };
    const tooLong = "This is too much text for a demo or a preview. Shorten it.";
    for (const kind of ["demo", "signup"] as const) {
      const w = await work(kind);
      expect(await refusal(w.make(big)), kind).toBe(tooLong);
      const r = await w.make({ notes: big.notes });
      const [row] = await db.select().from(changeRequest).where(eq(changeRequest.requirementId, r.requirementId));
      const acceptanceCriteria = big.criteria.map((text) => ({ id: randomUUID(), text }));
      expect(await refusal(updateProposal(db, w.boss, row.id, 1, { acceptanceCriteria })), kind).toBe(tooLong);
    }
    expect(await refusal((await work("private")).make(big))).toBeNull();
  });

  describe("saving", () => {
    const save = async (actor: Actor) => {
      session.actor = actor;
      const fn = vi.fn(async () => "ok");
      const { act } = await import("@/lib/action");
      const res = await act(fn);
      return { said: res?.ok ?? res?.error, ran: fn.mock.calls.length };
    };

    it("is limited for one organization, and for all public ones together", async () => {
      const [a, b] = [await work("demo"), await work("signup")];
      await used(`write:org:${a.org.id}`, 499, DAY);
      expect(await save(a.boss)).toEqual({ said: "ok", ran: 1 });
      expect(await save(a.boss)).toEqual({ said: "This organization has saved a lot today. Try again tomorrow.", ran: 0 });
      expect(await save(b.boss)).toEqual({ said: "ok", ran: 1 });
      await used("write:hour", 1500, HOUR);
      expect((await save(b.boss)).ran).toBe(0);
      await used("write:hour", 0, HOUR);
      await used("write:day", 10_000, DAY);
      expect((await save(b.boss)).ran).toBe(0);
      expect(await save((await work("private")).boss)).toEqual({ said: "ok", ran: 1 });
    });

    it("stops for the public before the database is full, and goes on for private organizations", async () => {
      const [demo, own] = [await work("demo"), await work("private")];
      vi.stubEnv("PUBLIC_STORAGE_MB", "1"); // every database is larger than that
      expect((await save(demo.boss)).said).toBe("There is no room for new work here right now. Everything already saved can still be read.");
      expect(await refusal(newDemo(db, null))).toMatch(/no room/);
      const visitor = { organization: "Late", name: "Ada", email: `${randomUUID()}@example.test`, password: "a-long-password-1" };
      expect(await refusal(signUpVisitor(db, visitor, null))).toMatch(/no room/);
      expect((await save(own.boss)).said).toBe("ok");
    });
  });

  describe("AI reviews sent together", () => {
    const flood = async (w: Awaited<ReturnType<typeof work>>, people: Actor[], each: number) => {
      const calls = vi.fn();
      const reviewer: Reviewer = { model: "test", review: async () => (calls(), await new Promise((r) => setTimeout(r, 50)), []) };
      const { requirementId } = await w.make();
      const said = await Promise.all(people.flatMap((p) => Array.from({ length: each }, () => refusal(runAiReview(db, p, requirementId, reviewer)))));
      return { calls: calls.mock.calls.length, said: [...new Set(said)] };
    };

    it.each(["private", "demo"] as const)("stay at ten an hour for one person (%s)", async (kind) => {
      const w = await work(kind);
      const r = await flood(w, [w.boss], 25);
      expect(r.calls).toBe(10);
      expect(r.said).toContain("AI review is limited to 10 runs per hour per person.");
    });

    it("stay at fifteen a day for one demo, so it cannot use up everyone's", async () => {
      const w = await work("demo");
      const people = [w.boss, await makeUser(db, "B", ["admin"], w.org), await makeUser(db, "C", ["admin"], w.org)];
      expect((await flood(w, people, 9)).calls).toBe(15);
      expect(await count("ai:demo")).toBe(15);
    });
  });

  describe("demos", () => {
    it("count a whole IPv6 network too, because one visitor can have thousands of addresses in it", async () => {
      expect(await newDemo(db, "2001:db8:1:1")).toHaveProperty("people");
      const [network] = await db.select().from(usageCount).where(like(usageCount.key, "demo:network:%"));
      expect(network.count).toBe(1);
      await used(network.key, 30, HOUR);
      expect(await newDemo(db, "2001:db8:1:ffff")).toEqual({ full: "hour" });
      expect(await newDemo(db, "2001:db8:2:1")).toHaveProperty("people");
    });

    it("cannot all be taken within one hour", async () => {
      await used("demo:hour", 50, HOUR);
      expect(await newDemo(db, null)).toEqual({ full: "hour" });
      expect(await count("demo:all")).toBe(0);
    });
  });

  describe("sign-up", () => {
    const form = (over = {}) => ({ organization: "Org", name: "Ada", email: `${randomUUID()}@example.test`, password: "a-long-password-1", ...over });

    it("is closed for ten minutes at most by attempts that fail", async () => {
      await used("signup:tries", 100, HOUR / 6);
      expect(await refusal(signUpVisitor(db, form(), null))).toBe("Many people are signing up right now. Try again in ten minutes.");
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + HOUR / 6 });
      const later = await refusal(signUpVisitor(db, form(), null));
      vi.useRealTimers();
      expect(later).toBeNull();
    });

    it("cannot be used up for the day within one hour, or by one IPv6 network", async () => {
      expect(await refusal(signUpVisitor(db, form(), "2001:db8:9:1"))).toBeNull();
      const [network] = await db.select().from(usageCount).where(like(usageCount.key, "signup:network:%"));
      await used(network.key, 10, HOUR);
      expect(await refusal(signUpVisitor(db, form(), "2001:db8:9:2"))).toMatch(/from your network/);
      await used("signup:hour", 15, HOUR);
      expect(await refusal(signUpVisitor(db, form(), null))).toBe("No more new organizations right now. Try again in an hour.");
      expect(await count("signup:all")).toBe(1);
    });

    it("refuses hidden characters before anything is counted", async () => {
      for (const over of [{ organization: "Or\u0000g" }, { name: "A\u0000da" }, { name: "Ada\nLovelace" }])
        expect(await refusal(signUpVisitor(db, form(over), null))).toBe("Names cannot contain line breaks or hidden characters.");
      expect(await db.select().from(usageCount).where(like(usageCount.key, "signup:%"))).toEqual([]);
      expect(await refusal(createOrganization(db, { name: "Or\u0000g", kind: "private" }))).toBe("Names cannot contain line breaks or hidden characters.");
    });

    it("never calls an address verified that nobody has proven", async () => {
      const verified = async (ids: string[]) => (await db.select().from(user).where(inArray(user.id, ids))).map((u) => u.emailVerified);
      const { userId } = await signUpOrganization(db, form(), "signup");
      const [w, own] = [await work("signup"), await work("private")];
      const claimed = await createUser(db, w.boss, { name: "Boss", email: `${randomUUID()}@example.test`, roles: [], password: "a-long-password-1" });
      expect(await verified([userId, claimed])).toEqual([false, false]);
      // The owner of a private installation vouches for the people they add: Microsoft sign-in links to them.
      const added = await createUser(db, own.boss, { name: "New", email: `${randomUUID()}@example.test`, roles: [] });
      const first = await signUpOrganization(db, form(), "private");
      expect(await verified([added, first.userId])).toEqual([true, true]);
      expect(await db.select().from(organization).where(eq(organization.id, w.org.id))).toHaveLength(1);
    });

    it("limits how many people its administrator can try to add, before any password is worked on", async () => {
      const [w, own] = [await work("signup"), await work("private")];
      const known = await makeUser(db, "Known", [], own.org);
      const add = (actor: Actor) => refusal(createUser(db, actor, { name: "X", email: known.email, roles: [], password: "a-long-password-1" }));
      await used(`people:${w.org.id}`, 59, DAY);
      expect(await add(w.boss)).toBe("A user with this email already exists.");
      expect(await add(w.boss)).toBe("You have added many people today. Try again tomorrow.");
      expect(await add(own.boss)).toBe("A user with this email already exists.");
    });
  });
});
