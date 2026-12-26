import { randomUUID } from "node:crypto";
import { eq, like } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { organization, usageCount, user } from "@/db/schema";
import { type Actor, AppError } from "@/features/access";
import { createFeature, createProject } from "@/features/admin/service";
import { signUpOrganization, signUpVisitor } from "@/features/organizations/signup";
import { createRequirement } from "@/features/requirements/service";
import { hasDb, testDb } from "./fixtures";

vi.hoisted(() => {
  process.env.AUTH_PASSWORD_LOGIN = "true";
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  process.env.BETTER_AUTH_SECRET = "integration-tests-only-not-a-real-secret-000";
});

const TAKEN = "An account with this email already exists. Sign in instead.";
const refusal = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e instanceof AppError ? e.message : Promise.reject(e)));

describe.skipIf(!hasDb)("creating an organization", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  const clear = () => db.delete(usageCount).where(like(usageCount.key, "signup:%"));
  beforeEach(async () => {
    vi.stubEnv("PUBLIC_SIGNUP", "true");
    vi.stubEnv("MICROSOFT_CLIENT_ID", "");
    await clear();
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => {
    await clear();
    await pool.end();
  });

  const form = (over = {}) => {
    const mark = randomUUID().slice(0, 8);
    return { organization: `Org ${mark}`, name: "Ada", email: `Ada-${mark}@Example.test`, password: "a-long-password-1", ...over };
  };
  const named = (name: string) => db.select().from(organization).where(eq(organization.name, name));

  it("makes its first person an administrator who can sign in and start working", async () => {
    const input = form();
    const { userId } = await signUpOrganization(db, input, "signup");
    const [org] = await named(input.organization);
    expect(org.kind).toBe("signup");

    const { auth } = await import("@/lib/auth");
    const res = await auth.api.signInEmail({ body: { email: input.email.toUpperCase(), password: input.password }, asResponse: true });
    expect(res.status).toBe(200);

    const actor: Actor = { id: userId, name: "Ada", email: input.email.toLowerCase(), roles: ["admin"], orgId: org.id, orgKind: "signup" };
    const { demoPeople } = await import("@/features/demo/service");
    expect(await demoPeople(db, actor)).toEqual([]);
    const p = await createProject(db, actor, { key: "EVT", name: "Events", ownerId: userId });
    const f = await createFeature(db, actor, { projectId: p.id, name: "Workshops" });
    const r = await createRequirement(db, actor, { projectId: p.id, featureId: f.id, title: "T", businessRule: "R", criteria: ["C"] });
    expect([r.number, r.changeRequestNumber]).toEqual([1, 1]);
  });

  it("refuses an address that is already used, in any capitals, and leaves nothing behind", async () => {
    const first = form();
    await signUpOrganization(db, first, "signup");
    const second = form({ email: ` ${first.email.toUpperCase()} ` });
    expect(await refusal(signUpOrganization(db, second, "signup"))).toBe(TAKEN);
    expect(await refusal(signUpVisitor(db, second, null))).toBe(TAKEN);
    expect(await named(second.organization)).toEqual([]);
  });

  it("makes one organization when the same form arrives twice at once", async () => {
    const input = form();
    const results = await Promise.all([refusal(signUpVisitor(db, input, null)), refusal(signUpVisitor(db, input, null))]);
    expect(results.sort()).toEqual([TAKEN, null].sort());
    expect(await named(input.organization)).toHaveLength(1);
  });

  it.each([
    [{ organization: "  " }, "The organization needs a name."],
    [{ name: " " }, "Enter your name."],
    [{ email: "ada" }, "Enter a valid email."],
    [{ password: "short" }, "Use at least 12 characters for the password."],
    [{ password: "x".repeat(129) }, "Use at most 128 characters for the password."],
  ])("refuses %j", async (over, message) => {
    const input = form(over);
    expect(await refusal(signUpVisitor(db, input, null))).toBe(message);
    expect(await named(input.organization)).toEqual([]);
    expect(await db.select().from(usageCount).where(like(usageCount.key, "signup:%"))).toEqual([]);
  });

  it("does nothing when sign-up is off", async () => {
    vi.stubEnv("PUBLIC_SIGNUP", "false");
    const input = form();
    expect(await refusal(signUpVisitor(db, input, null))).toBe("Creating an organization is not available here.");
    expect(await named(input.organization)).toEqual([]);
  });

  it("allows three an hour from one address, and other addresses still work", async () => {
    for (let i = 0; i < 3; i++) expect(await refusal(signUpVisitor(db, form(), "198.51.100.20"))).toBeNull();
    expect(await refusal(signUpVisitor(db, form(), "198.51.100.20"))).toBe("Several organizations were created from your network. Try again in an hour.");
    expect(await refusal(signUpVisitor(db, form(), "198.51.100.21"))).toBeNull();
  });

  it("stops at 50 a day, and guessing addresses does not use those up", async () => {
    const known = form();
    await signUpOrganization(db, known, "signup");
    for (let i = 0; i < 3; i++) await refusal(signUpVisitor(db, form({ email: known.email }), null));
    const counts = async () => Object.fromEntries((await db.select().from(usageCount).where(like(usageCount.key, "signup:%"))).map((r) => [r.key, r.count]));
    expect(await counts()).toEqual({ "signup:tries": 3 });

    expect(await refusal(signUpVisitor(db, form(), null))).toBeNull();
    await db.update(usageCount).set({ count: 50 }).where(eq(usageCount.key, "signup:all"));
    expect(await refusal(signUpVisitor(db, form(), null))).toBe("No more new organizations today. Try again tomorrow.");
  });

  it("makes a private organization for a company's own installation", async () => {
    const input = form();
    const { userId } = await signUpOrganization(db, input, "private");
    expect((await named(input.organization))[0].kind).toBe("private");
    expect((await db.select().from(user).where(eq(user.id, userId)))[0].email).toBe(input.email.toLowerCase());
  });
});
