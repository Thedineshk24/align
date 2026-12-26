"use server";

import { redirect } from "next/navigation";
import { AppError } from "@/features/access";
import { act, type ActionState, str } from "@/lib/action";
import {
  acceptChange,
  acknowledgeChange,
  deferChange,
  proposeChange,
  recordImpact,
  submitForReview,
  updateProposal,
  withdrawChange,
} from "./service";
import type { ProposalPatch } from "./schemas";

export async function proposeChangeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let number = 0;
  const res = await act(async (db, actor) => {
    const cr = await proposeChange(db, actor, {
      requirementId: str(fd, "requirementId"),
      kind: str(fd, "kind") === "design" ? "design" : "requirement",
    });
    number = cr.number;
  });
  if (number) redirect(`/changes/${number}?edit=1`);
  return res;
}

export async function updateProposalAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    let patch: ProposalPatch;
    try {
      patch = JSON.parse(str(fd, "payload"));
    } catch {
      throw new AppError("invalid", "The form could not be read. Reload and try again.");
    }
    const updated = await updateProposal(db, actor, str(fd, "changeRequestId"), Number(str(fd, "revision")), patch);
    return `Saved revision ${updated.revision}.`;
  });
}

export async function submitForReviewAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    await submitForReview(db, actor, str(fd, "changeRequestId"));
    return "Submitted for review. The owner and affected stakeholders were notified.";
  });
}

export async function recordImpactAction(_: ActionState, fd: FormData) {
  const hours = str(fd, "estimatedHours").trim();
  return act(async (db, actor) => {
    await recordImpact(db, actor, str(fd, "changeRequestId"), {
      team: str(fd, "team") as never,
      summary: str(fd, "summary"),
      estimatedHours: hours === "" ? null : Number(hours),
    });
    return "Impact recorded.";
  });
}

export async function acceptChangeAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    const r = await acceptChange(db, actor, str(fd, "changeRequestId"), {
      expectedRevision: Number(str(fd, "revision")),
      reason: str(fd, "reason"),
    });
    return `Accepted. Version ${r.version} is now the agreed version.`;
  });
}

export async function deferChangeAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    await deferChange(db, actor, str(fd, "changeRequestId"), { reason: str(fd, "reason") });
    return "Deferred. The agreed version is unchanged.";
  });
}

export async function withdrawChangeAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    await withdrawChange(db, actor, str(fd, "changeRequestId"));
    return "Withdrawn.";
  });
}

export async function acknowledgeChangeAction(_: ActionState, fd: FormData) {
  return act(async (db, actor) => {
    await acknowledgeChange(db, actor, str(fd, "changeRequestId"));
    return "Acknowledged.";
  });
}
