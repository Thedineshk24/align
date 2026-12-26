import { randomUUID } from "node:crypto";
import type { DB } from "@/db";
import type { Actor } from "@/features/access";
import { createFeature, createProject, setProjectMember } from "@/features/admin/service";
import { acceptChange, acknowledgeChange, proposeChange, recordImpact, submitForReview, updateProposal } from "@/features/change-requests/service";
import { createDiscussion, recordDecision } from "@/features/discussions/service";
import { createRequirement, markDevelopmentStarted } from "@/features/requirements/service";
import { recordReworkIncident } from "@/features/rework/service";

const DAY = 86_400_000;

/**
 * What a visitor finds in their copy: something waiting for everyone. Written with Align's own actions, so it can
 * never be in a state the app itself would not allow. Every name and link is made up.
 */
export async function fillSample(db: DB, { admin, priya, bo, quinn }: Record<"admin" | "priya" | "bo" | "quinn", Actor>) {
  const project = await createProject(db, admin, { key: "EVT", name: "Events", description: "Sample project. Everything in it is made up.", ownerId: priya.id });
  for (const p of [bo, quinn]) await setProjectMember(db, admin, project.id, p.id, true);
  const feature = await createFeature(db, priya, { projectId: project.id, name: "Workshops", description: "Booking, prices and refunds." });

  const draft = (title: string, businessRule: string, criteria: string[]) =>
    createRequirement(db, priya, { projectId: project.id, featureId: feature.id, title, businessRule, criteria, stakeholderIds: [bo.id, quinn.id] });

  /** Agreed as version 1, and read by everyone. */
  async function agree(r: Awaited<ReturnType<typeof draft>>, revision: number, reason: string) {
    await acceptChange(db, priya, r.changeRequestId, { expectedRevision: revision, reason });
    for (const p of [bo, quinn]) await acknowledgeChange(db, p, r.changeRequestId);
  }

  /** A change to the business rule, proposed after development started. */
  async function change(requirementId: string, businessRule: string, reason: string, affectedTeams: ("backend" | "qa")[]) {
    const cr = await proposeChange(db, priya, { requirementId, kind: "requirement" });
    const { revision } = await updateProposal(db, priya, cr.id, 1, { businessRule, reason, affectedTeams });
    await submitForReview(db, priya, cr.id);
    return { id: cr.id, revision };
  }

  // REQ-1: the change nobody told Bo about.
  const refunds = await draft("Workshop refunds", "Attendees get a full refund up to 7 days before the workshop.", [
    "The refund amount is shown before the attendee confirms",
    "The money goes back to the original payment method",
  ]);
  await agree(refunds, 1, "Agreed at the kickoff.");
  await markDevelopmentStarted(db, bo, refunds.requirementId);

  // REQ-2: agreed, with a question that became a decision.
  const price = await draft("Workshop price check", "Workshop prices are checked against the venue price list before a booking is confirmed.", [
    "A price below the venue minimum is refused with a clear message",
    "The booking summary shows the checked price",
  ]);
  const { revision } = await updateProposal(db, priya, price.changeRequestId, 1, {
    designRefs: [{ id: randomUUID(), url: "https://example.com/designs/workshop-price-form", label: "Price form" }],
  });
  await agree(price, revision, "Checked with the venue team.");
  const question = await createDiscussion(db, bo, { requirementId: price.requirementId, body: "Which price list counts when the venue changes its prices after a booking?", assigneeId: priya.id });
  await recordDecision(db, priya, {
    projectId: project.id,
    description: "A booking keeps the price it was made with.",
    reason: "Attendees have already paid. New venue prices count for new bookings only.",
    requirementIds: [price.requirementId],
    discussionId: question.id,
  });

  // REQ-3: a change with every team's answer, ready to decide.
  const capacity = await draft("Workshop capacity", "A workshop cannot take more bookings than its room has seats.", ["A booking beyond the last seat is refused"]);
  await agree(capacity, 1, "Agreed at the kickoff.");
  await markDevelopmentStarted(db, bo, capacity.requirementId);
  const seats = await change(capacity.requirementId, "A workshop cannot take more bookings than its room has seats, minus two seats kept free for speakers.", "Speakers had nowhere to sit at the last two workshops.", ["backend", "qa"]);
  await recordImpact(db, bo, seats.id, { team: "backend", summary: "The seat count is used in two places. Both need the new rule.", estimatedHours: 5 });
  await recordImpact(db, quinn, seats.id, { team: "qa", summary: "Three more tests: one seat left, two seats left, and a room with two seats.", estimatedHours: 3 });

  // REQ-4: a change that waits for Bo's impact.
  const waiting = await draft("Waiting list", "When a workshop is full, a free seat is offered to the first person on the waiting list for 24 hours.", [
    "The person sees how long the offer lasts",
    "After that the seat goes to the next person",
  ]);
  await agree(waiting, 1, "Agreed at the kickoff.");
  await markDevelopmentStarted(db, bo, waiting.requirementId);
  await change(waiting.requirementId, "When a workshop is full, a free seat is offered to the first person on the waiting list for 12 hours.", "Seats stayed empty because offers ran out too late.", ["backend"]);

  // REQ-5: still a draft, with a question for Quinn.
  const reminders = await draft("Reminder messages", "Attendees get a reminder two days before their workshop.", ["The reminder has the date, the time and the room"]);
  await createDiscussion(db, priya, { requirementId: reminders.requirementId, body: "What should happen when someone books one day before? Should they still get a reminder?", assigneeId: quinn.id });

  await recordReworkIncident(db, bo, {
    projectId: project.id,
    featureId: feature.id,
    requirementId: capacity.requirementId,
    category: "missed_communication",
    team: "backend",
    description: "The booking limit was built per day instead of per workshop.",
    reason: "The rule was changed in a chat, and the chat never reached us.",
    hours: 6,
    occurredOn: new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10),
  });

  // Last, so that it is on top of the inbox: 7 days became 14.
  const deadline = await change(refunds.requirementId, "Attendees get a full refund up to 14 days before the workshop.", "Venues now charge us from 14 days before the workshop.", ["backend", "qa"]);
  await recordImpact(db, bo, deadline.id, { team: "backend", summary: "The deadline is one setting. The refund message changes too.", estimatedHours: 2 });
  await recordImpact(db, quinn, deadline.id, { team: "qa", summary: "The tests around the deadline need new dates.", estimatedHours: 1 });
  await acceptChange(db, priya, deadline.id, { expectedRevision: deadline.revision, reason: "We cannot refund what the venue already charged." });
}
