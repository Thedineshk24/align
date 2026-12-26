import "server-only";
import { and, desc, eq, exists, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { acknowledgement, changeImpact, changeRequest, discussion, notification, project, requirement, requirementVersion } from "@/db/schema";
import { type Actor, isAdmin } from "@/features/access";
import { type ChangedPart, changedParts, diffSnapshots } from "@/features/change-requests/diff";
import { people, visibleProjects } from "@/features/queries";
import { groupNotes } from "./group";

/** Only updates about projects this person can still open: titles must not leak after they leave one. */
function readable(actor: Actor) {
  if (isAdmin(actor)) return undefined;
  return or(
    exists(
      db
        .select({ id: changeRequest.id })
        .from(changeRequest)
        .where(
          and(
            sql`${changeRequest.number} = substring(${notification.href} from '^/changes/([0-9]+)')::int`,
            visibleProjects(actor, changeRequest.projectId),
          ),
        ),
    ),
    exists(
      db
        .select({ id: requirement.id })
        .from(requirement)
        .where(
          and(
            sql`${requirement.number} = substring(${notification.href} from '^/requirements/REQ-([0-9]+)')::int`,
            visibleProjects(actor, requirement.projectId),
          ),
        ),
    ),
  );
}

/** Unread items as the inbox lists them: a change counts once however many updates it has. */
export async function unreadCount(actor: Actor) {
  const [{ n }] = await db
    .select({
      n: sql<number>`count(distinct case when ${notification.href} like '/changes/%' then ${notification.href} else ${notification.id}::text end)::int`,
    })
    .from(notification)
    .where(and(eq(notification.userId, actor.id), isNull(notification.readAt), readable(actor)));
  return n;
}

// Read more rows than are listed: several may belong to one change.
const NOTES_READ = 200;
const NOTES_LISTED = 40;
/** These announce the change itself, which its inbox row already does. */
const ANNOUNCES_CHANGE = ["ack_required", "change_proposed", "design_change"];

type WhatChanged = { baseline: boolean; status: (typeof changeRequest.$inferSelect)["status"]; parts: ChangedPart[] };

/** What each change alters, by change number. Only changes this person may see. */
async function whatChanged(actor: Actor, numbers: number[]) {
  if (!numbers.length) return new Map<number, WhatChanged>();
  const rows = await db
    .select({ cr: changeRequest, base: requirementVersion })
    .from(changeRequest)
    .leftJoin(requirementVersion, eq(requirementVersion.id, changeRequest.baseVersionId))
    .where(and(inArray(changeRequest.number, numbers), visibleProjects(actor, changeRequest.projectId)));
  return new Map<number, WhatChanged>(
    rows.map(({ cr, base }) => {
      const baseline = cr.kind === "baseline";
      return [cr.number, { baseline, status: cr.status, parts: changedParts(diffSnapshots(base, cr), baseline) }];
    }),
  );
}

/** What needs this person's attention, most actionable first. Every change is listed once. */
export async function getInbox(actor: Actor) {
  const myTeams = actor.roles.filter((r) => r !== "admin");
  const teamsLiteral = `{${myTeams.join(",")}}`; // bound as a parameter, cast to team[]
  const [acks, toDecide, needImpact, questions, notes] = await Promise.all([
    db
      .select({
        crId: changeRequest.id,
        crNumber: changeRequest.number,
        kind: changeRequest.kind,
        title: changeRequest.title,
        reason: changeRequest.reason,
        requirementNumber: requirement.number,
        version: requirementVersion.version,
        assignedAt: acknowledgement.assignedAt,
      })
      .from(acknowledgement)
      .innerJoin(changeRequest, eq(changeRequest.id, acknowledgement.changeRequestId))
      .innerJoin(requirement, eq(requirement.id, changeRequest.requirementId))
      .innerJoin(requirementVersion, eq(requirementVersion.id, acknowledgement.versionId))
      .where(and(eq(acknowledgement.userId, actor.id), isNull(acknowledgement.acknowledgedAt), visibleProjects(actor, changeRequest.projectId)))
      .orderBy(acknowledgement.assignedAt),
    db
      .select({ crNumber: changeRequest.number, kind: changeRequest.kind, title: changeRequest.title, requirementNumber: requirement.number, submittedAt: changeRequest.submittedAt })
      .from(changeRequest)
      .innerJoin(requirement, eq(requirement.id, changeRequest.requirementId))
      .innerJoin(project, eq(project.id, changeRequest.projectId))
      .where(
        and(
          eq(changeRequest.status, "pending_review"),
          visibleProjects(actor, changeRequest.projectId),
          sql`(${requirement.ownerId} = ${actor.id} or ${project.ownerId} = ${actor.id})`,
        ),
      )
      .orderBy(changeRequest.submittedAt),
    myTeams.length
      ? db
          .select({
            crNumber: changeRequest.number,
            title: changeRequest.title,
            requirementNumber: requirement.number,
            teams: changeRequest.affectedTeams,
          })
          .from(changeRequest)
          .innerJoin(requirement, eq(requirement.id, changeRequest.requirementId))
          .where(
            and(
              eq(changeRequest.status, "pending_review"),
              visibleProjects(actor, changeRequest.projectId),
              sql`${changeRequest.affectedTeams} && ${teamsLiteral}::team[]`,
              sql`not exists (select 1 from ${changeImpact} i where i.change_request_id = ${changeRequest.id} and i.team = any(${teamsLiteral}::team[]))`,
            ),
          )
      : Promise.resolve([]),
    db
      .select({ id: discussion.id, body: discussion.body, authorId: discussion.authorId, createdAt: discussion.createdAt, requirementNumber: requirement.number })
      .from(discussion)
      .innerJoin(requirement, eq(requirement.id, discussion.requirementId))
      .where(and(eq(discussion.assigneeId, actor.id), eq(discussion.status, "open"), visibleProjects(actor, discussion.projectId)))
      .orderBy(discussion.createdAt),
    db.select().from(notification).where(and(eq(notification.userId, actor.id), readable(actor))).orderBy(desc(notification.createdAt)).limit(NOTES_READ),
  ]);

  const groups = groupNotes(notes);
  const actionable = new Set([...acks, ...toDecide, ...needImpact].map((x) => x.crNumber));
  const impactAsked = new Set(needImpact.map((x) => x.crNumber));
  const mine = new Set(toDecide.map((x) => x.crNumber));
  // A change that needs something from this person is listed there, not again as a notification.
  const listed = groups.filter((g) => g.changeNumber === null || !actionable.has(g.changeNumber)).slice(0, NOTES_LISTED);

  const [who, changes] = await Promise.all([
    people(questions.map((q) => q.authorId)),
    whatChanged(actor, [...actionable, ...listed.flatMap((g) => g.changeNumber ?? [])]),
  ]);

  /** Everything the row needs to replace the change's own notifications. */
  const onRow = <T extends { crNumber: number }>(row: T) => {
    const g = groups.find((x) => x.changeNumber === row.crNumber);
    const news = g ? [g.latest, ...g.earlier].filter((n) => !ANNOUNCES_CHANGE.includes(n.kind)) : [];
    return {
      ...row,
      change: changes.get(row.crNumber),
      unread: g?.unread ?? false,
      latestNoteId: g?.latest.id,
      updates: [...new Set(news.map((n) => n.title))],
    };
  };

  return {
    acks: acks.map(onRow),
    toDecide: toDecide.map((c) => ({ ...onRow(c), needsMyImpact: impactAsked.has(c.crNumber) })),
    needImpact: needImpact.filter((c) => !mine.has(c.crNumber)).map(onRow),
    questions: questions.map((q) => ({ ...q, authorName: who.get(q.authorId)?.name ?? "Unknown" })),
    notes: listed.map((g) => ({ ...g, change: g.changeNumber === null ? undefined : changes.get(g.changeNumber) })),
    /** Unread anywhere on the page, including changes listed under an action. */
    anyUnread: groups.some((g) => g.unread),
  };
}
