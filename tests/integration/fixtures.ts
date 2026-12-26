import { randomUUID } from "node:crypto";
import { createDb } from "@/db";
import { feature, project, projectMember, user, userRole, type Role } from "@/db/schema";
import type { Actor } from "@/features/access";
import { assertTestDatabase } from "../db-guard";

export const hasDb = Boolean(process.env.DATABASE_URL);

export function testDb() {
  assertTestDatabase();
  return createDb(process.env.DATABASE_URL);
}

type DB = ReturnType<typeof createDb>["db"];

export async function makeUser(db: DB, name: string, roles: Role[]): Promise<Actor> {
  const id = randomUUID();
  const email = `${name.toLowerCase()}-${id.slice(0, 8)}@example.test`;
  await db.insert(user).values({ id, name, email, emailVerified: true });
  if (roles.length) await db.insert(userRole).values(roles.map((role) => ({ userId: id, role })));
  return { id, name, email, roles };
}

/** A project with one member per team, all synthetic. */
export async function makeTeam(db: DB) {
  const product = await makeUser(db, "Priya", ["product"]);
  const ux = await makeUser(db, "Uma", ["ux"]);
  const frontend = await makeUser(db, "Felix", ["frontend"]);
  const backend = await makeUser(db, "Bo", ["backend"]);
  const qa = await makeUser(db, "Quinn", ["qa"]);
  const outsider = await makeUser(db, "Olga", ["product"]);
  const members = [product, ux, frontend, backend, qa];

  const [p] = await db
    .insert(project)
    .values({ key: `T${randomUUID().slice(0, 6).toUpperCase()}`, name: "Events (test)", ownerId: product.id })
    .returning();
  await db.insert(projectMember).values(members.map((m) => ({ projectId: p.id, userId: m.id })));
  const [f] = await db.insert(feature).values({ projectId: p.id, name: "Workshops" }).returning();
  return { project: p, feature: f, product, ux, frontend, backend, qa, outsider, members };
}

export const figma = (v = "v1") => ({
  id: randomUUID(),
  url: "https://www.figma.com/design/AbC123/Workshop-pricing?node-id=1-2",
  label: "Pricing form",
  figmaVersion: v,
});
