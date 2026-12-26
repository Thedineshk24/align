"use server";

import { act, type ActionState, str } from "@/lib/action";
import { createDiscussion, recordDecision, replyToDiscussion, setDiscussionResolved } from "./service";

export async function createDiscussionAction(_: ActionState, fd: FormData) {
  const version = Number(str(fd, "version"));
  return act(async (db, actor) => {
    await createDiscussion(db, actor, {
      requirementId: str(fd, "requirementId"),
      body: str(fd, "body"),
      assigneeId: str(fd, "assigneeId") || null,
      version: Number.isInteger(version) && version > 0 ? version : null,
    });
    return "Question posted.";
  });
}

export async function replyAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    await replyToDiscussion(db, actor, str(fd, "discussionId"), { body: str(fd, "body") });
    return "Reply posted.";
  });
}

export async function setResolvedAction(_: ActionState, fd: FormData) {
  return act((db, actor) => setDiscussionResolved(db, actor, str(fd, "discussionId"), str(fd, "resolved") === "true"));
}

export async function recordDecisionAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    const d = await recordDecision(db, actor, {
      projectId: str(fd, "projectId"),
      description: str(fd, "description"),
      reason: str(fd, "reason"),
      requirementIds: fd.getAll("requirementIds").map(String),
      discussionId: str(fd, "discussionId") || null,
      changeRequestId: str(fd, "changeRequestId") || null,
    });
    return `Decision D-${d.number} recorded.`;
  });
}
