import "server-only";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { account, project, projectMember, user, userRole } from "@/db/schema";

export async function getMembersAdmin() {
  const [users, roles, projects, members, accounts] = await Promise.all([
    db.select({ id: user.id, name: user.name, email: user.email, createdAt: user.createdAt }).from(user).orderBy(asc(user.name)),
    db.select().from(userRole),
    db.select().from(project).orderBy(asc(project.key)),
    db.select().from(projectMember),
    db.select({ userId: account.userId, providerId: account.providerId }).from(account),
  ]);
  return {
    users: users.map((u) => ({
      ...u,
      roles: roles.filter((r) => r.userId === u.id).map((r) => r.role),
      signIn: accounts.filter((a) => a.userId === u.id).map((a) => (a.providerId === "credential" ? "password" : a.providerId)),
    })),
    projects: projects.map((p) => ({ ...p, memberIds: members.filter((m) => m.projectId === p.id).map((m) => m.userId) })),
  };
}
