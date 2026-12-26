import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { organization, user, userRole } from "@/db/schema";
import type { Actor } from "@/features/access";
import { auth } from "@/lib/auth";

/** The signed-in user with their workspace roles, once per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) return null;
  const rows = await db
    .select({ role: userRole.role, orgId: organization.id, orgKind: organization.kind })
    .from(user)
    .innerJoin(organization, eq(organization.id, user.orgId))
    .innerJoin(userRole, eq(userRole.userId, user.id))
    .where(eq(user.id, s.user.id));
  // Offboarding = remove every role (+ revoke sessions): a user with no roles has no access.
  if (!rows.length) return null;
  return { id: s.user.id, name: s.user.name, email: s.user.email, roles: rows.map((r) => r.role), orgId: rows[0].orgId, orgKind: rows[0].orgKind };
});

/** The email of someone who is signed in but has no role yet, so cannot open anything. */
export async function signedInWithoutAccess(): Promise<string | null> {
  const s = await auth.api.getSession({ headers: await headers() });
  return s && !(await getActor()) ? s.user.email : null;
}

export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login");
  return actor;
}
