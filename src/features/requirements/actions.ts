"use server";

import { redirect } from "next/navigation";
import { act, type ActionState, str } from "@/lib/action";
import {
  addDependency,
  addStakeholder,
  addWorkItem,
  createRequirement,
  markDevelopmentStarted,
  removeDependency,
  removeStakeholder,
  removeWorkItem,
  setRequirementStatus,
} from "./service";

export async function createRequirementAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let number = 0;
  const res = await act(async (db, actor) => {
    const r = await createRequirement(db, actor, {
      projectId: str(fd, "projectId"),
      featureId: str(fd, "featureId"),
      title: str(fd, "title"),
      businessRule: str(fd, "businessRule"),
      notes: str(fd, "notes"),
      criteria: str(fd, "criteria").split("\n"),
      stakeholderIds: fd.getAll("stakeholderIds").map(String),
    });
    number = r.number;
  });
  if (number) redirect(`/requirements/REQ-${number}`);
  return res;
}

export async function startDevelopmentAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    await markDevelopmentStarted(db, actor, str(fd, "requirementId"));
    return "Development started. Further changes now require impact review and acknowledgement.";
  });
}

export async function setStatusAction(_: ActionState, fd: FormData) {
  const status = str(fd, "status") === "done" ? "done" : "in_development";
  return act((db, actor) => setRequirementStatus(db, actor, str(fd, "requirementId"), status));
}

export async function addStakeholderAction(_: ActionState, fd: FormData) {
  return act((db, actor) => addStakeholder(db, actor, str(fd, "requirementId"), str(fd, "userId")));
}

export async function removeStakeholderAction(_: ActionState, fd: FormData) {
  return act((db, actor) => removeStakeholder(db, actor, str(fd, "requirementId"), str(fd, "userId")));
}

export async function addWorkItemAction(_: ActionState, fd: FormData) {
  const relation = str(fd, "relation");
  return act(async (db, actor) => {
    await addWorkItem(db, actor, {
      requirementId: str(fd, "requirementId"),
      url: str(fd, "url"),
      relation: relation === "tests" || relation === "related" ? relation : "implements",
      title: str(fd, "title"),
      type: str(fd, "type"),
    });
    return "Work item linked.";
  });
}

export async function removeWorkItemAction(_: ActionState, fd: FormData) {
  return act((db, actor) => removeWorkItem(db, actor, str(fd, "workItemId")));
}

export async function addDependencyAction(_: ActionState, fd: FormData) {
  return act((db, actor) => addDependency(db, actor, str(fd, "requirementId"), str(fd, "dependsOn")));
}

export async function removeDependencyAction(_: ActionState, fd: FormData) {
  return act((db, actor) => removeDependency(db, actor, str(fd, "requirementId"), str(fd, "dependsOnId")));
}
