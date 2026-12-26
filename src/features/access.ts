import { and, eq } from "drizzle-orm";
import type { Conn } from "@/db";
import { type OrgKind, project, projectMember, type Role } from "@/db/schema";

export type Actor = { id: string; name: string; email: string; roles: Role[]; orgId: string; orgKind: OrgKind };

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

/**
 * Admins can see every project of their organization (they manage membership); everyone else needs
 * membership. `missing` is what the caller was looking for: something of another organization, or of a
 * project the person is not in, gets the same answer as something that does not exist.
 */
export async function assertProjectAccess(conn: Conn, actor: Actor, projectId: string, missing = "Project not found.") {
  const [p] = await conn
    .select()
    .from(project)
    .where(and(eq(project.id, projectId), eq(project.orgId, actor.orgId)));
  if (!p) return fail("not_found", missing);
  if (isAdmin(actor)) return p;
  const [m] = await conn
    .select({ userId: projectMember.userId })
    .from(projectMember)
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, actor.id)));
  if (!m) fail("not_found", missing);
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
