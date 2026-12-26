import "server-only";
import { inArray, type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { project, projectMember, user, userRole, type Role } from "@/db/schema";
import { type Actor, isAdmin } from "@/features/access";

/** SQL condition limiting rows to projects the actor may see: for an admin, all of their own organization. */
export function visibleProjects(actor: Actor, column: PgColumn): SQL {
  if (isAdmin(actor)) return inArray(column, db.select({ id: project.id }).from(project).where(sql`${project.orgId} = ${actor.orgId}`));
  return inArray(
    column,
    db.select({ id: projectMember.projectId }).from(projectMember).where(sql`${projectMember.userId} = ${actor.id} and ${projectMember.orgId} = ${actor.orgId}`),
  );
}

export type Person = { id: string; name: string; email: string; roles: Role[] };

/** Users by id with their roles. Data volume is tiny, so this is one query instead of many joins. */
export async function people(ids: Iterable<string | null | undefined>): Promise<Map<string, Person>> {
  const unique = [...new Set([...ids].filter((x): x is string => Boolean(x)))];
  if (!unique.length) return new Map();
  const [users, roles] = await Promise.all([
    db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(inArray(user.id, unique)),
    db.select().from(userRole).where(inArray(userRole.userId, unique)),
  ]);
  return new Map(users.map((u) => [u.id, { ...u, roles: roles.filter((r) => r.userId === u.id).map((r) => r.role) }]));
}

export const nameOf = (map: Map<string, Person>, id: string | null | undefined) => (id ? (map.get(id)?.name ?? "Unknown") : "—");
