"use server";

import type { Role } from "@/db/schema";
import { act, type ActionState, str } from "@/lib/action";
import { passwordLoginEnabled } from "@/lib/auth";
import { renameOrganization } from "@/features/organizations/service";
import { createFeature, createProject, createUser, revokeSessions, setProjectMember, setUserRoles } from "./service";

const roles = (fd: FormData) => fd.getAll("roles").map(String) as Role[];

export async function createUserAction(_: ActionState, fd: FormData) {
  const password = str(fd, "password");
  return act(async (db, actor) => {
    await createUser(db, actor, {
      name: str(fd, "name"),
      email: str(fd, "email"),
      roles: roles(fd),
      password: passwordLoginEnabled && password ? password : undefined,
    });
    if (actor.orgKind === "demo") return "Added. Add them to a project below, then act as them from the bar at the top.";
    return actor.orgKind === "signup"
      ? "User created. They can sign in with their email and the password you set."
      : "User created. They can sign in with company SSO (or the password you set, if password sign-in is enabled).";
  });
}

export async function renameOrganizationAction(_: ActionState, fd: FormData) {
  return act((db, actor) => renameOrganization(db, actor, str(fd, "name")));
}

export async function setRolesAction(_: ActionState, fd: FormData) {
  return act((db, actor) => setUserRoles(db, actor, str(fd, "userId"), roles(fd)));
}

export async function revokeSessionsAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    await revokeSessions(db, actor, str(fd, "userId"));
    return "Signed out everywhere.";
  });
}

export async function createProjectAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    const p = await createProject(db, actor, {
      key: str(fd, "key"),
      name: str(fd, "name"),
      description: str(fd, "description"),
      ownerId: str(fd, "ownerId"),
    });
    return `Project ${p.key} created.`;
  });
}

export async function setMemberAction(_: ActionState, fd: FormData) {
  return act((db, actor) => setProjectMember(db, actor, str(fd, "projectId"), str(fd, "userId"), str(fd, "member") === "true"));
}

export async function createFeatureAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    const f = await createFeature(db, actor, { projectId: str(fd, "projectId"), name: str(fd, "name"), description: str(fd, "description") });
    return `Feature “${f.name}” created.`;
  });
}
