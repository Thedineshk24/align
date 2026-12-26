import { randomUUID } from "node:crypto";
import { eq, like } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { usageCount } from "@/db/schema";
import { AppError } from "@/features/access";
import { createFeature, createProject } from "@/features/admin/service";
import { runAiReview, type Reviewer } from "@/features/ai-review/service";
import { countUse } from "@/features/limits";
import { createRequirement } from "@/features/requirements/service";
import { hasDb, makeOrg, makeUser, testDb } from "./fixtures";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const refusal = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof AppError ? e.message : Promise.reject(e)));

describe.skipIf(!hasDb)("limits on what strangers can use up", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  afterAll(async () => {
    vi.useRealTimers();
    await db?.delete(usageCount).where(like(usageCount.key, "ai:%"));
    await pool?.end();
  });
  const limit = (max: number, message = "Full.", windowMs = HOUR) => ({ key: `test:${randomUUID()}`, max, windowMs, message });
  const counted = async (key: string) => (await db.select().from(usageCount).where(eq(usageCount.key, key))).map((r) => r.count);

  it("lets exactly the maximum through, also when everyone comes at once", async () => {
    const l = limit(10);
    const all = await Promise.all(Array.from({ length: 30 }, () => refusal(countUse(db, [l]))));
    expect(all.filter((x) => x === null)).toHaveLength(10);
    expect(all.filter((x) => x === "Full.")).toHaveLength(20);
    expect(await counted(l.key)).toEqual([10]);
  });

  it("does not use up one limit when another one refuses", async () => {
    const [mine, all] = [limit(5, "Mine."), limit(1, "All.")];
    expect(await refusal(countUse(db, [mine, all]))).toBeNull();
    expect(await refusal(countUse(db, [mine, all]))).toBe("All.");
    expect(await counted(mine.key)).toEqual([1]);
    expect(await refusal(countUse(db, [limit(0)]))).toBe("Full.");
  });

  it("starts again in the next window and forgets old ones", async () => {
    const l = limit(1);
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    expect(await refusal(countUse(db, [l]))).toBeNull();
    expect(await refusal(countUse(db, [l]))).toBe("Full.");
    vi.setSystemTime(start + HOUR);
    expect(await refusal(countUse(db, [l]))).toBeNull();
    vi.setSystemTime(start + 3 * DAY);
    await countUse(db, [limit(1)]);
    vi.useRealTimers();
    expect(await counted(l.key)).toEqual([]);
  });

  describe("AI reviews", () => {
    const calls = vi.fn();
    const reviewer: Reviewer = { model: "test", review: async () => (calls(), []) };
    async function withRequirement(kind: "private" | "signup" | "demo") {
      const org = await makeOrg(db, kind);
      const boss = await makeUser(db, "Ada", ["admin", "product"], org);
      const p = await createProject(db, boss, { key: "AI", name: "AI", ownerId: boss.id });
      const f = await createFeature(db, boss, { projectId: p.id, name: "F" });
      const r = await createRequirement(db, boss, { projectId: p.id, featureId: f.id, title: "T", businessRule: "R", criteria: ["C"] });
      /** Another person each time, as an admin could arrange to get around the limit per person. */
      const review = async () => refusal(runAiReview(db, await makeUser(db, "New", ["admin"], org), r.requirementId, reviewer));
      return { org, review };
    }
    const today = () => new Date(Math.floor(Date.now() / DAY) * DAY);
    const used = (key: string, count: number) =>
      db.insert(usageCount).values({ key, windowStart: today(), count }).onConflictDoUpdate({ target: [usageCount.key, usageCount.windowStart], set: { count } });

    it("are capped for each organization that signed up, before the provider is asked", async () => {
      await db.delete(usageCount).where(like(usageCount.key, "ai:%"));
      const { org, review } = await withRequirement("signup");
      await used(`ai:org:${org.id}`, 19);
      calls.mockClear();
      expect(await review()).toBeNull();
      expect(await review()).toBe("Your organization's AI reviews are used up for today.");
      expect(calls).toHaveBeenCalledTimes(1);
    });

    it("are capped for all demos together, and for demos and sign-ups together", async () => {
      await db.delete(usageCount).where(like(usageCount.key, "ai:%"));
      const demo = await withRequirement("demo");
      const signup = await withRequirement("signup");
      const own = await withRequirement("private");
      await used("ai:demo", 99);
      calls.mockClear();
      expect(await demo.review()).toBeNull();
      expect(await demo.review()).toBe("The demo's AI reviews are used up for today.");
      await used("ai:public", 150);
      expect(await signup.review()).toBe("AI reviews are used up for today. Everything else works.");
      expect(await own.review()).toBeNull();
      expect(calls).toHaveBeenCalledTimes(2);
    });
  });
});
