import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeRequest, notification, projectMember } from "@/db/schema";
import { acceptChange, acknowledgeChange, proposeChange, recordImpact, submitForReview, updateProposal, withdrawChange } from "@/features/change-requests/service";
import { getInbox, unreadCount } from "@/features/notifications/queries";
import { markRead } from "@/features/notifications/service";
import { createRequirement, markDevelopmentStarted } from "@/features/requirements/service";
import { hasDb, makeTeam, testDb } from "./fixtures";

const RULE = "Workshop ticket price must be greater than zero.";
const NEW_RULE = "Workshop ticket price must be at least the venue minimum.";

describe.skipIf(!hasDb)("inbox", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  let t: Awaited<ReturnType<typeof makeTeam>>;

  // A fresh team per test: inboxes are per person.
  beforeAll(async () => {
    t = await makeTeam(db);
  });
  afterAll(() => pool?.end());

  const getCr = async (id: string) => (await db.select().from(changeRequest).where(eq(changeRequest.id, id)))[0];
  type Inbox = Awaited<ReturnType<typeof getInbox>>;
  /** Every place one change is listed in an inbox. */
  const places = (i: Inbox, n: number) => [
    ...i.acks.filter((x) => x.crNumber === n).map(() => "acknowledge"),
    ...i.toDecide.filter((x) => x.crNumber === n).map(() => "decide"),
    ...i.needImpact.filter((x) => x.crNumber === n).map(() => "impact"),
    ...i.notes.filter((x) => x.changeNumber === n).map(() => "notification"),
  ];

  async function agreed() {
    const r = await createRequirement(db, t.product, {
      projectId: t.project.id,
      featureId: t.feature.id,
      title: "Workshop price validation",
      businessRule: RULE,
      criteria: ["Zero price is rejected."],
      stakeholderIds: [t.ux.id, t.backend.id, t.qa.id],
    });
    const cr = await getCr(r.changeRequestId);
    await acceptChange(db, t.product, cr.id, { expectedRevision: cr.revision, reason: "Agreed" });
    return { ...r, baseline: cr };
  }

  async function submitted(requirementId: string, affectedTeams: ("product" | "backend" | "qa")[]) {
    const p = await proposeChange(db, t.ux, { requirementId, kind: "requirement" });
    const d = await getCr(p.id);
    await updateProposal(db, t.ux, p.id, d.revision, { businessRule: NEW_RULE, reason: "Venues set a minimum", affectedTeams });
    await submitForReview(db, t.ux, p.id);
    return getCr(p.id);
  }

  it("lists a change once at every stage, always with what changed", async () => {
    const r = await agreed();
    await markDevelopmentStarted(db, t.backend, r.requirementId);

    // The baseline: listed to acknowledge, not repeated as a notification.
    let bo = await getInbox(t.backend);
    expect(places(bo, r.baseline.number)).toEqual(["acknowledge"]);
    expect(bo.acks[0].change?.baseline).toBe(true);
    expect(bo.acks[0].change?.parts[0]).toMatchObject({ label: "Business rule", text: RULE });

    // Proposed: Product owns the decision and is also an affected team.
    const cr = await submitted(r.requirementId, ["product", "backend", "qa"]);
    let priya = await getInbox(t.product);
    expect(places(priya, cr.number)).toEqual(["decide"]);
    expect(priya.toDecide.find((x) => x.crNumber === cr.number)?.needsMyImpact).toBe(true);
    bo = await getInbox(t.backend);
    expect(places(bo, cr.number)).toEqual(["impact"]);
    const seen = bo.needImpact[0].change!;
    expect(seen.parts).toHaveLength(1);
    expect(seen.parts[0]).toMatchObject({ label: "Business rule", kind: "modified" });

    // News about a listed change moves onto its row instead of disappearing.
    await recordImpact(db, t.backend, cr.id, { team: "backend", summary: "One endpoint", estimatedHours: 2 });
    await recordImpact(db, t.qa, cr.id, { team: "qa", summary: "Two tests", estimatedHours: 1 });
    priya = await getInbox(t.product);
    const row = priya.toDecide.find((x) => x.crNumber === cr.number)!;
    expect(places(priya, cr.number)).toEqual(["decide"]);
    expect([...row.updates].sort()).toEqual([`backend impact recorded on CR-${cr.number}`, `qa impact recorded on CR-${cr.number}`]);
    expect(row.unread).toBe(true);

    // Accepted: once to acknowledge, then once in the notification history.
    await acceptChange(db, t.product, cr.id, { expectedRevision: cr.revision, reason: "ok" });
    bo = await getInbox(t.backend);
    expect(places(bo, cr.number)).toEqual(["acknowledge"]);
    expect(bo.acks.find((a) => a.crNumber === cr.number)?.change?.parts).toHaveLength(1);
    await acknowledgeChange(db, t.backend, cr.id);
    bo = await getInbox(t.backend);
    expect(places(bo, cr.number)).toEqual(["notification"]);
    const group = bo.notes.find((g) => g.changeNumber === cr.number)!;
    expect(group.unread).toBe(false);
    expect(group.earlier).toHaveLength(1); // the original proposal is still there
    expect(group.change?.parts).toHaveLength(1);
  });

  it("knows when a proposal it still shows was withdrawn", async () => {
    t = await makeTeam(db);
    const r = await agreed();
    const cr = await submitted(r.requirementId, ["backend"]);
    await withdrawChange(db, t.ux, cr.id);
    const bo = await getInbox(t.backend);
    expect(places(bo, cr.number)).toEqual(["notification"]);
    expect(bo.notes.find((g) => g.changeNumber === cr.number)?.change?.status).toBe("withdrawn");
  });

  it("counts a change once in the badge, and reading it covers its older updates only", async () => {
    t = await makeTeam(db);
    const [one, two] = [await agreed(), await agreed()];
    const [first, another, question] = [`/changes/${one.changeRequestNumber}`, `/changes/${two.changeRequestNumber}`, `/requirements/REQ-${one.number}?tab=discussion`];
    await db.delete(notification).where(inArray(notification.userId, [t.qa.id, t.ux.id])); // start from an empty inbox
    const add = async (href: string, title: string, minute: number, userId = t.qa.id) =>
      (await db.insert(notification).values({ userId, kind: "impact_recorded", title, href, createdAt: new Date(2026, 0, 1, 0, minute) }).returning())[0];
    await add(first, "first", 1);
    const shown = await add(first, "second", 2);
    await add(another, "another change", 3);
    await add(question, "question", 4);
    await add(question, "reply", 5);
    const other = await add(first, "someone else's", 1, t.ux.id);
    expect(await unreadCount(t.qa)).toBe(4);

    // An update that arrived after the page was opened must stay unread.
    const late = await add(first, "third", 6);
    await markRead(db, t.qa, shown.id);
    const unread = (await db.select().from(notification).where(eq(notification.userId, t.qa.id))).filter((x) => !x.readAt).map((x) => x.title);
    expect(unread.sort()).toEqual(["another change", "question", "reply", "third"]);
    expect(late.readAt).toBeNull();

    // Nobody can mark someone else's notifications.
    await markRead(db, t.qa, other.id);
    expect((await db.select().from(notification).where(eq(notification.id, other.id)))[0].readAt).toBeNull();

    await markRead(db, t.qa);
    expect(await unreadCount(t.qa)).toBe(0);
    expect(await unreadCount(t.ux)).toBe(1);
  });

  it("shows nothing about a project to someone who left it", async () => {
    t = await makeTeam(db);
    const r = await agreed();
    const cr = await submitted(r.requirementId, ["backend"]);
    expect((await getInbox(t.backend)).needImpact).toHaveLength(1);
    await db.delete(projectMember).where(eq(projectMember.userId, t.backend.id));
    const bo = await getInbox(t.backend);
    expect([bo.acks, bo.toDecide, bo.needImpact]).toEqual([[], [], []]);
    // Not even the notifications they already had: the titles alone say what is being planned.
    expect(places(bo, cr.number)).toEqual([]);
    expect(bo.notes).toEqual([]);
    expect(await unreadCount(t.backend)).toBe(0);
  });
});
