import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import {
  account,
  acknowledgement,
  changeRequest,
  feature,
  project,
  projectMember,
  requirement,
  requirementStakeholder,
  ROLES,
  type Role,
  session,
  user,
  userRole,
} from "@/db/schema";
import { type Actor, assertProjectAccess, fail, pgCode, requireRole } from "@/features/access";
import { audit } from "@/features/events";
import { parseInput } from "@/features/validate";

const rolesSchema = z.array(z.enum(ROLES)).transform((r) => [...new Set(r)]);

const userSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  email: z.email("Enter a valid email.").trim().toLowerCase(),
  roles: rolesSchema,
  password: z.string().min(12, "Passwords need at least 12 characters.").max(128).optional(),
});

/** Admin-only. There is no self-registration: SSO and password sign-in both require this record. */
export async function createUser(db: DB, actor: Actor, input: z.input<typeof userSchema>) {
  requireRole(actor, "admin");
  const data = parseInput(userSchema, input);
  const { name, email, roles, password } = data;
  const id = randomUUID();
  const hashed = password ? await hashPassword(password) : null;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(user).values({ id, name, email, emailVerified: true });
      if (roles.length) await tx.insert(userRole).values(roles.map((role) => ({ userId: id, role })));
      if (hashed) await tx.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hashed });
      await audit(tx, { projectId: null, actorId: actor.id, entityType: "user", entityId: id, action: "created", data: { roles } });
    });
  } catch (e) {
    if (pgCode(e) === "23505") fail("conflict", "A user with this email already exists.");
    throw e;
  }
  return id;
}

export async function setUserRoles(db: DB, actor: Actor, userId: string, roles: Role[]) {
  requireRole(actor, "admin");
  const data = parseInput(rolesSchema, roles);
  if (userId === actor.id && !data.includes("admin")) fail("invalid", "You cannot remove your own admin role.");
  await db.transaction(async (tx) => {
    await tx.delete(userRole).where(eq(userRole.userId, userId));
    if (data.length) await tx.insert(userRole).values(data.map((role) => ({ userId, role })));
    await audit(tx, { projectId: null, actorId: actor.id, entityType: "user", entityId: userId, action: "roles_set", data: { roles: data } });
  });
}

/** Signs a user out everywhere (e.g. when they leave the team). */
export async function revokeSessions(db: DB, actor: Actor, userId: string) {
  requireRole(actor, "admin");
  await db.delete(session).where(eq(session.userId, userId));
  await audit(db, { projectId: null, actorId: actor.id, entityType: "user", entityId: userId, action: "sessions_revoked" });
}

const projectSchema = z.object({
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,9}$/, "Key: 2–10 letters or digits, starting with a letter."),
  name: z.string().trim().min(1, "Name is required.").max(120),
  description: z.string().trim().max(2000).default(""),
  ownerId: z.string().min(1),
});

export async function createProject(db: DB, actor: Actor, input: z.input<typeof projectSchema>) {
  requireRole(actor, "admin");
  const data = parseInput(projectSchema, input);
  try {
    return await db.transaction(async (tx) => {
      const [p] = await tx.insert(project).values(data).returning();
      await tx.insert(projectMember).values({ projectId: p.id, userId: data.ownerId });
      await audit(tx, { projectId: p.id, actorId: actor.id, entityType: "project", entityId: p.id, action: "created" });
      return p;
    });
  } catch (e) {
    if (pgCode(e) === "23505") fail("conflict", "That project key is already used.");
    throw e;
  }
}

export async function setProjectMember(db: DB, actor: Actor, projectId: string, userId: string, member: boolean) {
  requireRole(actor, "admin");
  const p = await assertProjectAccess(db, actor, projectId);
  if (!member && p.ownerId === userId) fail("invalid", "The project owner must stay a member.");
  await db.transaction(async (tx) => {
    if (member) await tx.insert(projectMember).values({ projectId, userId }).onConflictDoNothing();
    else {
      await tx.delete(projectMember).where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, userId)));
      // Nobody is left waiting for someone who can no longer open the project. Requirements they own keep
      // their owner; what they already acknowledged is history and stays.
      await tx.delete(requirementStakeholder).where(
        and(
          eq(requirementStakeholder.userId, userId),
          inArray(
            requirementStakeholder.requirementId,
            tx.select({ id: requirement.id }).from(requirement).where(and(eq(requirement.projectId, projectId), ne(requirement.ownerId, userId))),
          ),
        ),
      );
      await tx.delete(acknowledgement).where(
        and(
          eq(acknowledgement.userId, userId),
          isNull(acknowledgement.acknowledgedAt),
          inArray(acknowledgement.changeRequestId, tx.select({ id: changeRequest.id }).from(changeRequest).where(eq(changeRequest.projectId, projectId))),
        ),
      );
    }
    await audit(tx, { projectId, actorId: actor.id, entityType: "project", entityId: projectId, action: member ? "member_added" : "member_removed", data: { userId } });
  });
}

const featureSchema = z.object({
  projectId: z.uuid(),
  name: z.string().trim().min(1, "Name is required.").max(120),
  description: z.string().trim().max(2000).default(""),
});

/** Product and admins shape the feature list. */
export async function createFeature(db: DB, actor: Actor, input: z.input<typeof featureSchema>) {
  const data = parseInput(featureSchema, input);
  await assertProjectAccess(db, actor, data.projectId);
  requireRole(actor, "product");
  try {
    const [f] = await db.insert(feature).values(data).returning();
    await audit(db, { projectId: f.projectId, actorId: actor.id, entityType: "feature", entityId: f.id, action: "created" });
    return f;
  } catch (e) {
    if (pgCode(e) === "23505") fail("conflict", "A feature with this name already exists.");
    throw e;
  }
}
