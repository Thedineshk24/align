import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { user } from "@/db/schema";
import { createUser } from "@/features/admin/service";
import { hasDb, makeUser, testDb } from "./fixtures";

// Read when the auth module loads.
vi.hoisted(() => {
  process.env.AUTH_PASSWORD_LOGIN = "true";
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  process.env.BETTER_AUTH_SECRET = "integration-tests-only-not-a-real-secret-000";
});

const PASSWORD = "synthetic-test-password";

describe.skipIf(!hasDb)("sign-in and profile", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  let handler: (req: Request) => Promise<Response>;

  beforeAll(async () => {
    handler = (await import("@/lib/auth")).auth.handler;
  });
  afterAll(() => pool?.end());

  /** Each call claims a new network address, as an attacker can on some hosts. */
  let n = 0;
  const post = (path: string, body: object, cookie?: string) =>
    handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          "x-forwarded-for": `198.51.${Math.floor(++n / 250)}.${(n % 250) + 1}`,
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
  const signIn = (email: string, password: string) => post("/sign-in/email", { email, password });

  async function account(name: string) {
    const admin = await makeUser(db, "Ada", ["admin"]);
    const email = `${name.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@example.test`;
    const id = await createUser(db, admin, { name, email, roles: ["ux"], password: PASSWORD });
    return { id, email };
  }

  it("does not let people rename themselves", async () => {
    const uma = await account("Uma");
    const signedIn = await signIn(uma.email, PASSWORD);
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    for (const path of ["/update-user", "/update-user/", "//update-user", "/update-user?x=1", "/%75pdate-user"])
      expect((await post(path, { name: "Priya Product" }, cookie)).status, path).not.toBe(200);
    expect((await db.select().from(user).where(eq(user.id, uma.id)))[0].name).toBe("Uma");
  });

  it("keeps the organization out of the session it returns", async () => {
    const uma = await account("Uma");
    const signedIn = await signIn(uma.email, PASSWORD);
    const cookie = signedIn.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const session = await handler(new Request("http://localhost:3000/api/auth/get-session", { headers: { cookie } }));
    const body = (await session.json()) as { user: Record<string, unknown> };
    expect(body.user.id).toBe(uma.id);
    expect(body.user).not.toHaveProperty("orgId");
    expect(await signedIn.json()).not.toHaveProperty("user.orgId");
  });

  it("limits password guesses per account, whatever address they claim to come from", async () => {
    const uma = await account("Uma");
    const bo = await account("Bo");
    // All at once: guesses must not slip through while earlier ones are being checked.
    const statuses = (await Promise.all(Array.from({ length: 30 }, () => signIn(uma.email, "wrong-password-0000")))).map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(20);
    expect(statuses.filter((s) => s === 429)).toHaveLength(10);

    // Other spellings of the address are the same account.
    const blocked = await signIn(` ${uma.email.toUpperCase()} `, PASSWORD);
    expect(blocked.status).not.toBe(200);
    const again = await signIn(uma.email.toUpperCase(), PASSWORD);
    expect(again.status).toBe(429);
    const wait = Number(again.headers.get("x-retry-after"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(300);

    expect((await signIn(bo.email, PASSWORD)).status).toBe(200);
  });

  it("forgets earlier mistakes after a successful sign-in", async () => {
    const uma = await account("Uma");
    for (let i = 0; i < 15; i++) await signIn(uma.email, "wrong-password-0000");
    expect((await signIn(uma.email, PASSWORD)).status).toBe(200);
    for (let i = 0; i < 15; i++) expect((await signIn(uma.email, "wrong-password-0000")).status).toBe(401);
  });
});
