import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/shared/action-form";
import { ChangedParts } from "@/components/shared/diff-view";
import { Empty, PageHeader, Pill, Section } from "@/components/shared/ui-bits";
import { acknowledgeChangeAction } from "@/features/change-requests/actions";
import { markReadAction } from "@/features/notifications/actions";
import { getInbox } from "@/features/notifications/queries";
import { crRef, formatDateTime, reqRef } from "@/lib/format";
import { requireActor } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage() {
  const actor = await requireActor();
  const inbox = await getInbox(actor);
  const unread = inbox.notes.filter((n) => n.unread).length;

  const actionable = inbox.acks.length + inbox.toDecide.length + inbox.needImpact.length > 0;

  return (
    <>
      <PageHeader title="Inbox" meta={<span>Changes to acknowledge, decisions waiting on you, and questions assigned to you.</span>} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 p-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-8">
          <Section title={`Acknowledge (${inbox.acks.length})`}>
            {inbox.acks.length === 0 ? (
              <Empty>You are up to date with every accepted change.</Empty>
            ) : (
              <ul className="divide-y rounded-md border">
                {inbox.acks.map((a) => (
                  <li key={a.crNumber} className="space-y-2 px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="min-w-0 flex-1 basis-60">
                        <Link href={`/changes/${a.crNumber}`} className="font-medium hover:underline">
                          <Unread show={a.unread} />
                          {reqRef(a.requirementNumber)} v{a.version}: {a.title}
                        </Link>
                        <p className="line-clamp-2 text-xs text-muted-foreground">
                          {crRef(a.crNumber)} · {a.kind === "design" ? "Design change" : a.kind === "baseline" ? "Agreed baseline" : "Requirement change"}
                          {a.reason ? ` · ${a.reason}` : ""} · assigned {formatDateTime(a.assignedAt)}
                        </p>
                      </div>
                      <Link href={`/changes/${a.crNumber}`} className="text-sm underline-offset-2 hover:underline">
                        Review changes
                      </Link>
                      <ActionForm action={acknowledgeChangeAction} submit="Acknowledge" variant="outline" hideSuccess>
                        <input type="hidden" name="changeRequestId" value={a.crId} />
                      </ActionForm>
                      {a.unread && <ReadButton id={a.latestNoteId} />}
                    </div>
                    <Updates titles={a.updates} />
                    {a.change && <ChangedParts parts={a.change.parts} />}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Waiting for your decision (${inbox.toDecide.length})`}>
            {inbox.toDecide.length === 0 ? (
              <Empty>No proposals are waiting for you to accept or defer.</Empty>
            ) : (
              <ul className="divide-y rounded-md border">
                {inbox.toDecide.map((c) => (
                  <li key={c.crNumber} className="space-y-2 px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <Pill tone="amber">Pending review</Pill>
                      <Link href={`/changes/${c.crNumber}`} className="min-w-0 flex-1 basis-60 font-medium hover:underline">
                        <Unread show={c.unread} />
                        {crRef(c.crNumber)} · {reqRef(c.requirementNumber)}: {c.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">{formatDateTime(c.submittedAt)}</span>
                      {c.unread && <ReadButton id={c.latestNoteId} />}
                    </div>
                    {c.needsMyImpact && (
                      <p className="text-xs">
                        <Link href={`/changes/${c.crNumber}#impact`} className="font-medium underline underline-offset-2">
                          Your team&apos;s impact assessment is requested
                        </Link>
                      </p>
                    )}
                    <Updates titles={c.updates} />
                    {c.change && <ChangedParts parts={c.change.parts} />}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Impact review requested (${inbox.needImpact.length})`}>
            {inbox.needImpact.length === 0 ? (
              <Empty>
                {inbox.toDecide.some((c) => c.needsMyImpact)
                  ? "No other pending proposals need your team's impact assessment."
                  : "No pending proposals need your team's impact assessment."}
              </Empty>
            ) : (
              <ul className="divide-y rounded-md border">
                {inbox.needImpact.map((c) => (
                  <li key={c.crNumber} className="space-y-2 px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <Link href={`/changes/${c.crNumber}#impact`} className="min-w-0 flex-1 basis-60 font-medium hover:underline">
                        <Unread show={c.unread} />
                        {crRef(c.crNumber)} · {reqRef(c.requirementNumber)}: {c.title}
                      </Link>
                      <span className="text-xs text-muted-foreground">teams: {c.teams.join(", ")}</span>
                      {c.unread && <ReadButton id={c.latestNoteId} />}
                    </div>
                    <Updates titles={c.updates} />
                    {c.change && <ChangedParts parts={c.change.parts} />}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Questions assigned to you (${inbox.questions.length})`}>
            {inbox.questions.length === 0 ? (
              <Empty>No open questions are assigned to you.</Empty>
            ) : (
              <ul className="divide-y rounded-md border">
                {inbox.questions.map((q) => (
                  <li key={q.id} className="px-3 py-2.5">
                    <Link href={`/requirements/${reqRef(q.requirementNumber)}?tab=discussion#d-${q.id}`} className="line-clamp-2 text-sm hover:underline">
                      {q.body}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {reqRef(q.requirementNumber)} · asked by {q.authorName} · {formatDateTime(q.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <Section
          title={`Notifications${unread ? ` (${unread} unread)` : ""}`}
          aside={
            inbox.anyUnread ? (
              <ActionForm action={markReadAction} submit="Mark all read" variant="ghost" size="xs" hideSuccess />
            ) : undefined
          }
        >
          {inbox.notes.length === 0 ? (
            <Empty>{actionable ? "Nothing else. The changes that need you are listed first." : "No notifications yet."}</Empty>
          ) : (
            <ul className="divide-y rounded-md border">
              {inbox.notes.map(({ latest: n, earlier, unread, change }) => (
                <li key={n.id} className={cn("flex items-start gap-2 px-3 py-2", unread && "bg-amber-50/50 dark:bg-amber-950/20")}>
                  <span aria-hidden className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", unread ? "bg-amber-500" : "bg-transparent")} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <Link href={n.href} className="text-sm hover:underline">
                      {unread && <span className="sr-only">Unread: </span>}
                      {n.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</p>
                    {change && change.parts.length > 0 && (
                      <details>
                        <summary className={summaryCls}>{whatLabel(change)}</summary>
                        <div className="pt-1">
                          <ChangedParts parts={change.parts} />
                        </div>
                      </details>
                    )}
                    {earlier.length > 0 && (
                      <details>
                        <summary className={summaryCls}>
                          {earlier.length} earlier {earlier.length === 1 ? "update" : "updates"}
                        </summary>
                        <ul className="space-y-0.5 pt-1 text-xs text-muted-foreground">
                          {earlier.map((e) => (
                            <li key={e.id}>
                              {e.title} · {formatDateTime(e.createdAt)}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                  {unread && <ReadButton id={n.id} />}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}

/** A proposal that is no longer open says so, or it would still look live. */
function whatLabel({ baseline, status }: { baseline: boolean; status: string }) {
  if (status === "accepted") return baseline ? "What was agreed" : "What changed";
  return `What was proposed${status === "withdrawn" || status === "deferred" ? ` (${status})` : ""}`;
}

const summaryCls = "cursor-pointer text-xs text-muted-foreground hover:text-foreground";

function Unread({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <>
      <span aria-hidden className="mr-1.5 inline-block size-1.5 rounded-full bg-amber-500 align-middle" />
      <span className="sr-only">Unread: </span>
    </>
  );
}

function ReadButton({ id }: { id?: string }) {
  return (
    <ActionForm action={markReadAction} submit="Read" variant="ghost" size="xs" hideSuccess>
      <input type="hidden" name="notificationId" value={id} />
    </ActionForm>
  );
}

/** News about a listed change, such as another team's impact assessment. */
function Updates({ titles }: { titles: string[] }) {
  if (!titles.length) return null;
  return <p className="text-xs text-muted-foreground">Updates: {titles.join(" · ")}</p>;
}
