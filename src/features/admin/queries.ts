import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { account, organization, project, projectMember, user, userRole } from "@/db/schema";
import type { Actor } from "@/features/access";

/** The people and projects of the admin's organization. The caller checks that they are an admin. */
export async function getMembersAdmin(actor: Actor) {
  const [[org], users, roles, projects, members, accounts] = await Promise.all([
    db.select({ name: organization.name }).from(organization).where(eq(organization.id, actor.orgId)),
    db.select({ id: user.id, name: user.name, email: user.email, createdAt: user.createdAt }).from(user).where(eq(user.orgId, actor.orgId)).orderBy(asc(user.name)),
    db.select({ userId: userRole.userId, role: userRole.role }).from(userRole).innerJoin(user, eq(user.id, userRole.userId)).where(eq(user.orgId, actor.orgId)),
    db.select().from(project).where(eq(project.orgId, actor.orgId)).orderBy(asc(project.key)),
    db.select().from(projectMember).where(eq(projectMember.orgId, actor.orgId)),
    db.select({ userId: account.userId, providerId: account.providerId }).from(account).innerJoin(user, eq(user.id, account.userId)).where(eq(user.orgId, actor.orgId)),
  ]);
  return {
    organization: org.name,
    users: users.map((u) => ({
      ...u,
      roles: roles.filter((r) => r.userId === u.id).map((r) => r.role),
      signIn: accounts.filter((a) => a.userId === u.id).map((a) => (a.providerId === "credential" ? "password" : a.providerId)),
    })),
    projects: projects.map((p) => ({ ...p, memberIds: members.filter((m) => m.projectId === p.id).map((m) => m.userId) })),
  };
}
