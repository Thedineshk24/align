"use server";

import { AppError } from "@/features/access";
import { act, type ActionState, str } from "@/lib/action";
import { configuredReviewer } from "./provider";
import { convertFindingToDiscussion, dismissFinding, runAiReview } from "./service";

export async function runAiReviewAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    const res = await runAiReview(db, actor, str(fd, "requirementId"), configuredReviewer());
    if (!res.ok) throw new AppError("invalid", res.error);
    return res.findings ? `${res.findings} finding(s) to review.` : "No material findings.";
  });
}

export async function dismissFindingAction(_: ActionState, fd: FormData) {
  return act((db, actor) => dismissFinding(db, actor, str(fd, "findingId")));
}

export async function convertFindingAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    await convertFindingToDiscussion(db, actor, str(fd, "findingId"));
    return "Added to the discussion.";
  });
}
