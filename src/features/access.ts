import { and, eq } from "drizzle-orm";
import type { Conn } from "@/db";
import { project, projectMember, type Role } from "@/db/schema";

export type Actor = { id: string; name: string; email: string; roles: Role[] };

export type ErrorCode = "forbidden" | "not_found" | "conflict" | "invalid";

/** Expected, user-facing failure. Anything else is a bug and is not shown verbatim. */
export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const fail = (code: ErrorCode, message: string): never => {
  throw new AppError(code, message);
};

export const hasRole = (actor: Actor, ...roles: Role[]) => actor.roles.some((r) => roles.includes(r));
export const isAdmin = (actor: Actor) => hasRole(actor, "admin");

export function requireRole(actor: Actor, ...roles: Role[]) {
  if (!isAdmin(actor) && !hasRole(actor, ...roles)) fail("forbidden", `Requires role: ${roles.join(" or ")}.`);
}

/** Admins can see every project (they manage membership); everyone else needs membership. */
export async function assertProjectAccess(conn: Conn, actor: Actor, projectId: string) {
  const [p] = await conn.select().from(project).where(eq(project.id, projectId));
  if (!p) return fail("not_found", "Project not found.");
  if (isAdmin(actor)) return p;
  const [m] = await conn
    .select({ userId: projectMember.userId })
    .from(projectMember)
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, actor.id)));
  // Same message as missing: do not reveal which projects exist.
  if (!m) fail("not_found", "Project not found.");
  return p;
}

export async function isProjectMember(conn: Conn, projectId: string, userId: string) {
  const [m] = await conn
    .select({ userId: projectMember.userId })
    .from(projectMember)
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, userId)));
  return Boolean(m);
}

/** Who may accept or defer: the requirement owner, the project owner, or an administrator (e.g. when the owner is away). */
export const canDecide = (actor: Actor, req: { ownerId: string }, proj: { ownerId: string }) =>
  actor.id === req.ownerId || actor.id === proj.ownerId || isAdmin(actor);

/** Postgres SQLSTATE from a pg or drizzle-wrapped error. */
export function pgCode(e: unknown): string | undefined {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code ?? err?.cause?.code;
}
