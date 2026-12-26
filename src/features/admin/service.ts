import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { and, count, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import type { Conn, DB } from "@/db";
import {
  account,
  acknowledgement,
  changeRequest,
  feature,
  organization,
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
import { countUse, DAY } from "@/features/limits";
import { nameSchema, parseInput } from "@/features/validate";

const rolesSchema = z.array(z.enum(ROLES)).transform((r) => [...new Set(r)]);

const userSchema = z.object({
  name: nameSchema("Name is required."),
  email: z.email("Enter a valid email.").trim().toLowerCase(),
  roles: rolesSchema,
  password: z.string().min(12, "Passwords need at least 12 characters.").max(128).optional(),
});

/** Someone in the admin's own organization. Anyone else gets the same answer as a person who does not exist. */
async function person(conn: Conn, actor: Actor, userId: string) {
  const [u] = await conn
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, userId), eq(user.orgId, actor.orgId)));
  if (!u) fail("not_found", "Person not found.");
}

/** One at a time per organization, for rules about all of its people together. Others may still read it and refer to it. */
const lockOrganization = (tx: Conn, actor: Actor) =>
  tx.select({ id: organization.id }).from(organization).where(eq(organization.id, actor.orgId)).for("no key update");

/** Organizations of strangers share one database, so each can add only so many people. */
const MAX_PEOPLE = {
  demo: [12, "A demo can have up to 12 people."],
  signup: [50, "An organization can have up to 50 people here."],
} as const;

export const demoEmail = (id: string) => `${id}@demo.align.test`;

/**
 * Admin-only: SSO and password sign-in both require this record. In a demo only the name and roles count:
 * the address is made up and there is no password, so nobody's real address is ever stored.
 * Only the admin of a private organization vouches for an address: Microsoft sign-in links to those alone.
 */
export async function createUser(db: DB, actor: Actor, input: Omit<z.input<typeof userSchema>, "email"> & { email?: string }) {
  requireRole(actor, "admin");
  const id = randomUUID();
  const demo = actor.orgKind === "demo";
  const data = parseInput(userSchema, demo ? { name: input.name, roles: input.roles, email: demoEmail(id) } : { ...input, email: input.email ?? "" });
  const { name, email, roles, password } = data;
  // Refusals count too: they say whether an address has an account, and each password takes a moment of full work.
  if (actor.orgKind === "signup")
    await countUse(db, [{ key: `people:${actor.orgId}`, max: 60, windowMs: DAY, message: "You have added many people today. Try again tomorrow." }]);
  const hashed = password ? await hashPassword(password) : null;
  try {
    await db.transaction(async (tx) => {
      if (actor.orgKind !== "private") {
        const [max, message] = MAX_PEOPLE[actor.orgKind];
        await lockOrganization(tx, actor);
        const [{ n }] = await tx.select({ n: count() }).from(user).where(eq(user.orgId, actor.orgId));
        if (n >= max) fail("invalid", message);
      }
      await tx.insert(user).values({ id, orgId: actor.orgId, name, email, emailVerified: actor.orgKind === "private" });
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
    // Two admins removing each other at the same moment would leave nobody in charge: the second one waits
    // here and then finds out that they are no longer an admin.
    await lockOrganization(tx, actor);
    const [still] = await tx.select({ role: userRole.role }).from(userRole).where(and(eq(userRole.userId, actor.id), eq(userRole.role, "admin")));
    if (!still) fail("forbidden", "Requires role: admin.");
    await person(tx, actor, userId);
    await tx.delete(userRole).where(eq(userRole.userId, userId));
    if (data.length) await tx.insert(userRole).values(data.map((role) => ({ userId, role })));
    await audit(tx, { projectId: null, actorId: actor.id, entityType: "user", entityId: userId, action: "roles_set", data: { roles: data } });
  });
}

/** Signs a user out everywhere (e.g. when they leave the team). */
export async function revokeSessions(db: DB, actor: Actor, userId: string) {
  requireRole(actor, "admin");
  await person(db, actor, userId);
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
  await person(db, actor, data.ownerId);
  try {
    return await db.transaction(async (tx) => {
      const [p] = await tx.insert(project).values({ ...data, orgId: actor.orgId }).returning();
      await tx.insert(projectMember).values({ projectId: p.id, userId: data.ownerId, orgId: actor.orgId });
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
  await person(db, actor, userId);
  if (!member && p.ownerId === userId) fail("invalid", "The project owner must stay a member.");
  await db.transaction(async (tx) => {
    if (member) await tx.insert(projectMember).values({ projectId, userId, orgId: actor.orgId }).onConflictDoNothing();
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
