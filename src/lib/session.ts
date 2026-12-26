import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { userRole } from "@/db/schema";
import type { Actor } from "@/features/access";
import { auth } from "@/lib/auth";

/** The signed-in user with their workspace roles, once per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) return null;
  const roles = await db.select({ role: userRole.role }).from(userRole).where(eq(userRole.userId, s.user.id));
  // Offboarding = remove every role (+ revoke sessions): a user with no roles has no access.
  if (!roles.length) return null;
  return { id: s.user.id, name: s.user.name, email: s.user.email, roles: roles.map((r) => r.role) };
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
