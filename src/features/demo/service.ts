import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { type Role, user, userRole } from "@/db/schema";
import { type Actor, fail } from "@/features/access";
import { createUser, demoEmail } from "@/features/admin/service";
import { countUse, DAY, HOUR, type Limit, LimitReached, requireRoom, visitorLimits } from "@/features/limits";
import { createOrganization } from "@/features/organizations/service";
import { fillSample } from "./sample";

/**
 * A new private copy of the sample. Not one transaction: everything in it would then carry the same time.
 * If it stops halfway, nobody can open what is left, because nobody is signed in to it.
 */
export async function createDemo(db: DB): Promise<{ orgId: string; people: Actor[] }> {
  const org = await createOrganization(db, { name: "Align demo", kind: "demo" });
  const common = { orgId: org.id, orgKind: org.kind };
  const adminId = randomUUID();
  const admin: Actor = { id: adminId, name: "Admin", email: demoEmail(adminId), roles: ["admin"], ...common };
  await db.transaction(async (tx) => {
    await tx.insert(user).values({ id: admin.id, orgId: org.id, name: admin.name, email: admin.email, emailVerified: false });
    await tx.insert(userRole).values({ userId: admin.id, role: "admin" });
  });
  const add = async (name: string, role: Role): Promise<Actor> => {
    const id = await createUser(db, admin, { name, roles: [role] });
    return { id, name, email: demoEmail(id), roles: [role], ...common };
  };
  const bo = await add("Bo", "backend");
  const priya = await add("Priya", "product");
  const quinn = await add("Quinn", "qa");
  await fillSample(db, { admin, priya, bo, quinn });
  return { orgId: org.id, people: [bo, priya, quinn, admin] };
}

/** New copies a day for the whole site. A setting, so it can be raised without new code; 0 stops new demos. */
function dailyLimit() {
  const n = Number(process.env.DEMO_DAILY_LIMIT?.trim() || 200);
  return Number.isFinite(n) ? n : 200;
}

/** A copy for a visitor, or which limit is full. */
export async function newDemo(db: DB, address: string | null) {
  const day: Limit = { key: "demo:all", max: dailyLimit(), windowMs: DAY, message: "No more new demos today." };
  // At most a quarter of them in one hour, so nobody can take them all at once.
  const hour: Limit = { key: "demo:hour", max: Math.max(20, Math.ceil(day.max / 4)), windowMs: HOUR, message: "Many demos are starting right now." };
  await requireRoom(db);
  try {
    await countUse(db, [day, hour, ...visitorLimits("demo", address, 10, 30, "Too many new demos from this address.")]);
  } catch (e) {
    if (e instanceof LimitReached) return { full: e.limit === day ? ("day" as const) : ("hour" as const) };
    throw e;
  }
  return createDemo(db);
}

const TITLES: Record<Role, string> = {
  product: "product owner",
  ux: "designer",
  frontend: "frontend developer",
  backend: "backend developer",
  qa: "tester",
  admin: "administrator",
};
const titleOf = (roles: Role[]) => (Object.keys(TITLES) as Role[]).filter((r) => roles.includes(r)).map((r) => TITLES[r])[0] ?? "no access";

/** Everyone in this demo, in the order they were added. Someone who is only an administrator comes last. */
export async function demoPeople(db: DB, actor: Actor) {
  if (actor.orgKind !== "demo") return [];
  const rows = await db
    .select({ id: user.id, name: user.name, role: userRole.role })
    .from(user)
    .leftJoin(userRole, eq(userRole.userId, user.id))
    .where(eq(user.orgId, actor.orgId))
    .orderBy(asc(user.createdAt), asc(user.id));
  const people = new Map<string, { id: string; name: string; roles: Role[] }>();
  for (const r of rows) {
    const p = people.get(r.id) ?? { id: r.id, name: r.name, roles: [] };
    if (r.role) p.roles.push(r.role);
    people.set(r.id, p);
  }
  const last = (p: { roles: Role[] }) => Number(p.roles.length === 1 && p.roles[0] === "admin");
  return [...people.values()].sort((a, b) => last(a) - last(b)).map(({ id, name, roles }) => ({ id, name, title: titleOf(roles), canOpen: roles.length > 0 }));
}

/** Someone the visitor may act as: in their own demo, and with a role. */
export async function demoPerson(db: DB, actor: Actor, userId: string): Promise<Actor> {
  const rows =
    actor.orgKind === "demo"
      ? await db
          .select({ id: user.id, name: user.name, email: user.email, role: userRole.role })
          .from(user)
          .innerJoin(userRole, eq(userRole.userId, user.id))
          .where(and(eq(user.id, userId), eq(user.orgId, actor.orgId)))
      : [];
  if (!rows.length) return fail("not_found", "Person not found.");
  const { id, name, email } = rows[0];
  return { id, name, email, roles: rows.map((r) => r.role), orgId: actor.orgId, orgKind: actor.orgKind };
}
