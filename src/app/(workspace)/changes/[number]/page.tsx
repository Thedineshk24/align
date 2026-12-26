import { Check, Clock, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/shared/action-form";
import { DiffSummary, DiffView } from "@/components/shared/diff-view";
import { Empty, Field, inputCls, Notice, PageHeader, Pill, Prose, Section, StatusPill, textareaCls } from "@/components/shared/ui-bits";
import {
  acceptChangeAction,
  acknowledgeChangeAction,
  deferChangeAction,
  recordImpactAction,
  submitForReviewAction,
  withdrawChangeAction,
} from "@/features/change-requests/actions";
import { getChangePage } from "@/features/change-requests/queries";
import { formatDateTime, reqRef } from "@/lib/format";
import { refNumber } from "@/lib/refs";
import { requireActor } from "@/lib/session";
import { ProposalEditor } from "./proposal-editor";

export async function generateMetadata({ params }: PageProps<"/changes/[number]">): Promise<Metadata> {
  return { title: `CR-${(await params).number}` };
}

const KIND = { baseline: "Baseline", requirement: "Requirement change", design: "Design change" } as const;

export default async function ChangePage({ params, searchParams }: PageProps<"/changes/[number]">) {
  const [{ number }, sp] = await Promise.all([params, searchParams]);
  const n = refNumber(number);
  if (!n) notFound();
  const actor = await requireActor();
  const p = await getChangePage(actor, n);
  if (!p) notFound();
  const { cr, req, proj, feat, base, diff, who } = p;
  const isBaseline = cr.kind === "baseline";
  const ackDone = p.acks.filter((a) => a.acknowledgedAt).length;
  const estHours = p.impacts.reduce((s, i) => s + (i.estimatedHours ?? 0), 0);
  const linked = p.workItems.filter((w) => p.linkedWorkItemIds.includes(w.id));
  const blockers = [
    ...(p.stale ? ["Another version was accepted after this proposal was created (conflict)."] : []),
    ...(p.requiredTeams.length === 0 && cr.track === "standard" && p.inDev && !isBaseline ? ["Name the affected teams (standard change after development start)."] : []),
    ...p.missingImpact.map((t) => `Impact review missing: ${t}`),
    ...(!isBaseline && !cr.reason.trim() ? ["Explain why the change is needed."] : []),
    ...(p.isOpen && !isBaseline && !diff.changed ? ["The proposal does not change anything yet."] : []),
  ];

  return (
    <>
      <PageHeader
        crumbs={[
          { label: proj.key, href: `/projects/${proj.key}` },
          { label: feat.name, href: `/projects/${proj.key}/features/${feat.id}` },
          { label: reqRef(req.number), href: `/requirements/${reqRef(req.number)}` },
          { label: `CR-${cr.number}` },
        ]}
        title={<>CR-{cr.number} · {KIND[cr.kind]}: {cr.title}</>}
        meta={
          <>
            <StatusPill status={cr.status} />
            {!isBaseline && <Pill>{cr.track}</Pill>}
            {(cr.afterDevStart ?? (p.isOpen && p.inDev)) && !isBaseline && <Pill tone="red">After development started</Pill>}
            <span>
              {base ? `v${base.version}` : "nothing"} → {p.resulting ? `v${p.resulting.version}` : "proposed"} · by {who.get(cr.authorId)?.name} · revision {cr.revision}
            </span>
          </>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-8">
          {p.stale && (
            <Notice tone="red">
              <strong>Conflict:</strong> REQ-{req.number} moved to v{p.current?.version} after this proposal was based on v{base?.version ?? "—"}. It cannot be accepted; withdraw it and propose again from the current version.
            </Notice>
          )}

          <section aria-labelledby="summary" className="space-y-3 rounded-md border p-4">
            <h2 id="summary" className="sr-only">Summary</h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{isBaseline ? "Proposed baseline" : "What changed"}</span>
              {!isBaseline && <DiffSummary diff={diff} />}
            </div>
            {!isBaseline && (
              <div>
                <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Why</p>
                {cr.reason ? <Prose text={cr.reason} /> : <p className="text-sm text-muted-foreground">No reason given yet.</p>}
              </div>
            )}
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-muted-foreground">Affected teams</dt><dd>{cr.affectedTeams.length ? cr.affectedTeams.join(", ") : "all stakeholders"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Estimated extra effort</dt><dd>{p.impacts.length ? `${estHours} h (estimate)` : "not assessed"}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Acknowledged</dt><dd>{p.acks.length ? `${ackDone} of ${p.acks.length}` : "—"}</dd></div>
            </dl>
            {cr.decidedAt && (
              <p className="text-sm">
                <span className="font-medium">{cr.status === "accepted" ? "Accepted" : "Deferred"}</span> by {cr.decidedBy ? who.get(cr.decidedBy)?.name : "—"} on {formatDateTime(cr.decidedAt)}
                {cr.decisionReason ? <> — “{cr.decisionReason}”</> : null}
              </p>
            )}
          </section>

          <Section title={isBaseline ? "Content" : `Comparison: v${base?.version} → ${p.resulting ? `v${p.resulting.version}` : "proposal"}`}>
            <DiffView diff={diff} baseline={isBaseline} />
          </Section>

          {p.isOpen && (
            <Section title="Edit proposal">
              <details open={sp.edit === "1" || cr.status === "draft"} className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm text-muted-foreground">Any project member can refine this proposal. Saving is rejected if someone else saved first.</summary>
                <div className="pt-3">
                  {/* The editor remounts per revision (so another person's save is never overwritten), which drops its own success message; this line carries it. */}
                  <p role="status" className="mb-2 text-xs text-muted-foreground">
                    Revision {cr.revision} saved {formatDateTime(cr.updatedAt)}.
                  </p>
                  <ProposalEditor
                    key={cr.revision}
                    changeRequestId={cr.id}
                    revision={cr.revision}
                    isBaseline={isBaseline}
                    workItems={p.workItems.map((w) => ({ id: w.id, adoId: w.adoId, title: w.title }))}
                    initial={{
                      title: cr.title,
                      businessRule: cr.businessRule,
                      notes: cr.notes,
                      acceptanceCriteria: cr.acceptanceCriteria,
                      designRefs: cr.designRefs,
                      reason: cr.reason,
                      affectedTeams: cr.affectedTeams,
                      track: cr.track,
                      workItemIds: p.linkedWorkItemIds,
                    }}
                  />
                </div>
              </details>
            </Section>
          )}

          {!isBaseline && (
            <Section title="Impact assessment" className="scroll-mt-4">
              <div id="impact" />
              {p.impacts.length === 0 ? <Empty>No impact recorded yet.</Empty> : (
                <ul className="divide-y rounded-md border text-sm">
                  {p.impacts.map((i) => (
                    <li key={i.id} className="space-y-0.5 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium capitalize">{i.team}</span>
                        {i.estimatedHours != null && <Pill>{i.estimatedHours} h est.</Pill>}
                        {i.crRevision < cr.revision && <Pill tone="amber">assessed on revision {i.crRevision}; proposal changed since</Pill>}
                        <span className="text-xs text-muted-foreground">{who.get(i.authorId)?.name} · {formatDateTime(i.updatedAt)}</span>
                      </div>
                      <Prose text={i.summary} />
                    </li>
                  ))}
                </ul>
              )}
              {p.isOpen && p.myTeams.length > 0 && (
                <ActionForm action={recordImpactAction} submit="Save impact" variant="outline" resetOnSuccess className="rounded-md border p-3">
                  <input type="hidden" name="changeRequestId" value={cr.id} />
                  <div className="grid gap-3 sm:grid-cols-[160px_140px]">
                    <Field label="Team" htmlFor="i-team">
                      <select id="i-team" name="team" className={inputCls}>{p.myTeams.map((t) => <option key={t}>{t}</option>)}</select>
                    </Field>
                    <Field label="Extra effort (hours, estimate)" htmlFor="i-hours">
                      <input id="i-hours" name="estimatedHours" type="number" min={0} max={1000} step={0.5} className={inputCls} />
                    </Field>
                  </div>
                  <Field label="Impact (UI, API, data, tests, edge cases…)" htmlFor="i-summary">
                    <textarea id="i-summary" name="summary" required maxLength={2000} className={textareaCls} />
                  </Field>
                </ActionForm>
              )}
            </Section>
          )}
        </div>

        <aside className="space-y-6 text-sm">
          {p.isOpen && (
            <Section title="Decision">
              {blockers.length > 0 && (
                <ul className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                  {blockers.map((b) => <li key={b}>• {b}</li>)}
                </ul>
              )}
              {p.canDecide ? (
                <div className="space-y-3">
                  <ActionForm action={acceptChangeAction} submit={isBaseline ? "Agree baseline" : "Accept change"} confirm={`Accept revision ${cr.revision}? This creates an immutable version and notifies stakeholders.`}>
                    <input type="hidden" name="changeRequestId" value={cr.id} />
                    <input type="hidden" name="revision" value={cr.revision} />
                    <Field label="Decision note" htmlFor="d-accept"><input id="d-accept" name="reason" maxLength={2000} className={inputCls} /></Field>
                  </ActionForm>
                  {!isBaseline && (
                    <ActionForm action={deferChangeAction} submit="Defer" variant="outline">
                      <input type="hidden" name="changeRequestId" value={cr.id} />
                      <Field label="Reason for deferring" htmlFor="d-defer"><input id="d-defer" name="reason" required maxLength={2000} className={inputCls} /></Field>
                    </ActionForm>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Accepting or deferring is up to {who.get(req.ownerId)?.name} (owner) or the project owner.</p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {cr.status === "draft" && p.canSubmit && (
                  <ActionForm action={submitForReviewAction} submit="Submit for review" variant="secondary">
                    <input type="hidden" name="changeRequestId" value={cr.id} />
                  </ActionForm>
                )}
                {!isBaseline && p.canSubmit && (
                  <ActionForm action={withdrawChangeAction} submit="Withdraw" variant="ghost" confirm="Withdraw this proposal? It stays in history.">
                    <input type="hidden" name="changeRequestId" value={cr.id} />
                  </ActionForm>
                )}
              </div>
            </Section>
          )}

          <Section title={`Acknowledgements${p.acks.length ? ` (${ackDone}/${p.acks.length})` : ""}`}>
            {p.myAck && !p.myAck.acknowledgedAt && (
              <ActionForm action={acknowledgeChangeAction} submit={`I have read v${p.resulting?.version}`}>
                <input type="hidden" name="changeRequestId" value={cr.id} />
                <p className="text-xs text-muted-foreground">Acknowledging means you have read and understood this change — not that you approve it.</p>
              </ActionForm>
            )}
            {p.acks.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {cr.status === "accepted" ? (cr.afterDevStart ? "Nobody else needed to acknowledge this." : "No acknowledgement was required (accepted before development started).") : "Assigned when the change is accepted."}
              </p>
            ) : (
              <ul className="space-y-1">
                {p.acks.map((a) => (
                  <li key={a.id} className="flex items-center gap-2">
                    {a.acknowledgedAt ? <Check className="size-4 text-emerald-600" aria-hidden /> : <Clock className="size-4 text-amber-600" aria-hidden />}
                    <span className="flex-1">{who.get(a.userId)?.name} <span className="text-xs text-muted-foreground">{who.get(a.userId)?.roles.join(", ")}</span></span>
                    <span className="text-xs text-muted-foreground">{a.acknowledgedAt ? formatDateTime(a.acknowledgedAt) : "Pending"}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {!isBaseline && (
            <Section title="Affected ADO work items">
              {linked.length === 0 ? <p className="text-xs text-muted-foreground">None marked.</p> : (
                <ul className="space-y-1">
                  {linked.map((w) => (
                    <li key={w.id}>
                      <a href={w.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">
                        #{w.adoId} {w.title}<ExternalLink className="size-3" aria-hidden /><span className="sr-only">(opens Azure DevOps)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          <Section title="Requirement">
            <Link href={`/requirements/${reqRef(req.number)}`} className="hover:underline">{reqRef(req.number)} · {p.current?.title ?? cr.title}</Link>
            <p className="text-xs text-muted-foreground">Owner {who.get(req.ownerId)?.name} · {p.current ? `current v${p.current.version}` : "no agreed version"}</p>
          </Section>
        </aside>
      </div>
    </>
  );
}
