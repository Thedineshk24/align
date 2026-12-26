"use server";

import { act, type ActionState, str } from "@/lib/action";
import { recordReworkIncident } from "./service";

export async function recordReworkAction(_: ActionState, fd: FormData) {
  // The feature select carries "<projectId>:<featureId>"; the service re-validates both.
  const [projectId = "", featureId = ""] = str(fd, "featureProject").split(":");
  const hours = str(fd, "hours").trim();
  return act(async (db, actor) => {
    await recordReworkIncident(db, actor, {
      projectId,
      featureId,
      requirementRef: str(fd, "requirementRef"),
      category: str(fd, "category") as never,
      team: str(fd, "team") as never,
      description: str(fd, "description"),
      reason: str(fd, "reason"),
      hours: hours === "" ? Number.NaN : Number(hours),
      occurredOn: str(fd, "occurredOn"),
    });
    return "Rework incident recorded.";
  });
}
