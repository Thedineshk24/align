import { randomUUID } from "node:crypto";
import { createDb } from "@/db";
import { poolConfig } from "@/db/connection";
import { feature, type OrgKind, project, projectMember, user, userRole, type Role } from "@/db/schema";
import type { Actor } from "@/features/access";
import { createOrganization } from "@/features/organizations/service";
import { assertTestDatabase } from "../db-guard";

export const hasDb = Boolean(process.env.DATABASE_URL);

export function testDb() {
  assertTestDatabase();
  return createDb(poolConfig());
}

type DB = ReturnType<typeof createDb>["db"];

export type Org = { id: string; name: string; kind: OrgKind };
export const makeOrg = (db: DB, kind: OrgKind = "private"): Promise<Org> =>
  createOrganization(db, { name: `Test ${randomUUID().slice(0, 8)}`, kind });

/** The organization of everyone who is not given another one: one per test file. */
let shared: Promise<Org> | undefined;

export async function makeUser(db: DB, name: string, roles: Role[], org?: Org): Promise<Actor> {
  const { id: orgId, kind: orgKind } = org ?? (await (shared ??= makeOrg(db)));
  const id = randomUUID();
  const email = `${name.toLowerCase()}-${id.slice(0, 8)}@example.test`;
  await db.insert(user).values({ id, orgId, name, email, emailVerified: true });
  if (roles.length) await db.insert(userRole).values(roles.map((role) => ({ userId: id, role })));
  return { id, name, email, roles, orgId, orgKind };
}

/** A project with one member per team, all synthetic. */
export async function makeTeam(db: DB, inOrg?: Org) {
  const org = inOrg ?? (await (shared ??= makeOrg(db)));
  const product = await makeUser(db, "Priya", ["product"], org);
  const ux = await makeUser(db, "Uma", ["ux"], org);
  const frontend = await makeUser(db, "Felix", ["frontend"], org);
  const backend = await makeUser(db, "Bo", ["backend"], org);
  const qa = await makeUser(db, "Quinn", ["qa"], org);
  const outsider = await makeUser(db, "Olga", ["product"], org);
  const members = [product, ux, frontend, backend, qa];

  const [p] = await db
    .insert(project)
    .values({ key: `T${randomUUID().slice(0, 6).toUpperCase()}`, name: "Events (test)", ownerId: product.id, orgId: org.id })
    .returning();
  await db.insert(projectMember).values(members.map((m) => ({ projectId: p.id, userId: m.id, orgId: org.id })));
  const [f] = await db.insert(feature).values({ projectId: p.id, name: "Workshops" }).returning();
  return { org, project: p, feature: f, product, ux, frontend, backend, qa, outsider, members };
}

export const figma = (v = "v1") => ({
  id: randomUUID(),
  url: "https://www.figma.com/design/AbC123/Workshop-pricing?node-id=1-2",
  label: "Pricing form",
  figmaVersion: v,
});
