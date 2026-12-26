import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/shared/action-form";
import { Empty, Field, inputCls, PageHeader, Section, textareaCls } from "@/components/shared/ui-bits";
import { reworkCategoryEnum, TEAMS } from "@/db/schema";
import { getMetrics, reworkFormOptions } from "@/features/metrics/queries";
import { recordReworkAction } from "@/features/rework/actions";
import { formatDate, humanize, latestDay, reqRef } from "@/lib/format";
import { requireActor } from "@/lib/session";

export const metadata: Metadata = { title: "Rework metrics" };

function Stat({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="border-l-2 pl-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

const TARGETS = [
  ["Miscommunication-related rework", "40% reduction vs. measured baseline"],
  ["Uncommunicated material changes", "Zero"],
  ["Changes acknowledged within one working day", "≥ 90%"],
  ["QA bugs from ambiguous requirements", "30% reduction vs. baseline"],
  ["Active requirement adoption", "≥ 90%"],
  ["Additional administrative effort", "< 10 min / person / day"],
];

export default async function MetricsPage() {
  const actor = await requireActor();
  const [m, features] = await Promise.all([getMetrics(actor), reworkFormOptions(actor)]);
  const ackRate = m.acks.due ? Math.round((m.acks.within24h / m.acks.due) * 100) : null;
  const reworkHours = m.rework.reduce((s, r) => s + r.hours, 0);
  const qaBugs = m.rework.find((r) => r.category === "qa_bug_ambiguous_requirement")?.incidents ?? 0;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageHeader title="Rework metrics" meta={<span>Computed only from records in Align. Compare against a baseline measured from comparable earlier work before claiming improvement.</span>} />
      <div className="space-y-10 p-6">
        <Section title="Change communication">
          {m.changes.baselines + m.changes.reqAfterDev + m.changes.designAfterDev + m.changes.acceptedBeforeDev === 0 ? (
            <Empty>No decided changes yet. Numbers appear once baselines and changes are accepted or deferred.</Empty>
          ) : (
            <dl className="grid gap-4 sm:grid-cols-3 xl:grid-cols-6">
              <Stat label="Requirement changes after dev start" value={m.changes.reqAfterDev} />
              <Stat label="Design changes after dev start" value={m.changes.designAfterDev} />
              <Stat label="Accepted after dev start" value={m.changes.acceptedAfterDev} note={`${m.changes.deferredAfterDev} deferred`} />
              <Stat label="Changes agreed before dev start" value={m.changes.acceptedBeforeDev} />
              <Stat label="Baselines agreed" value={m.changes.baselines} />
              <Stat label="Estimated extra effort (accepted, after dev)" value={`${m.estimates.hours} h`} note={`estimate from ${m.estimates.n} impact reviews`} />
            </dl>
          )}
        </Section>

        <Section title="Acknowledgement">
          {m.acks.total === 0 ? <Empty>No acknowledgements have been requested yet.</Empty> : (
            <dl className="grid gap-4 sm:grid-cols-4">
              <Stat label="Acknowledged" value={`${m.acks.done} / ${m.acks.total}`} />
              <Stat label="Within 24 hours" value={ackRate === null ? "—" : `${ackRate}%`} note="calendar hours; waiting under 24 h is not counted" />
              <Stat label="Median time to acknowledge" value={m.acks.medianHours == null ? "—" : `${m.acks.medianHours.toFixed(1)} h`} />
              <Stat label="Pending over 24 h" value={m.acks.overdue} />
            </dl>
          )}
        </Section>

        <Section title="Questions and rework">
          <dl className="grid gap-4 sm:grid-cols-4">
            <Stat label="Unresolved questions" value={m.questions.open} note={m.questions.oldestOpenDays ? `oldest ${Math.floor(m.questions.oldestOpenDays)} days` : undefined} />
            <Stat label="Actual rework hours (recorded)" value={`${reworkHours} h`} note={`${m.rework.reduce((s, r) => s + r.incidents, 0)} incidents`} />
            <Stat label="QA bugs from ambiguous requirements" value={qaBugs} note="recorded as rework incidents" />
            <Stat label="Administrative effort" value="Not measured" note="collect with a short pilot survey" />
          </dl>
          {m.rework.length > 0 && (
            <table className="mt-3 w-full max-w-xl text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th scope="col" className="py-1 font-medium">Category</th><th scope="col" className="py-1 text-right font-medium">Incidents</th><th scope="col" className="py-1 text-right font-medium">Actual hours</th></tr></thead>
              <tbody className="divide-y">
                {m.rework.map((r) => <tr key={r.category}><td className="py-1">{humanize(r.category)}</td><td className="py-1 text-right tabular-nums">{r.incidents}</td><td className="py-1 text-right tabular-nums">{r.hours}</td></tr>)}
              </tbody>
            </table>
          )}
        </Section>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
          <Section title="Rework incidents">
            {m.incidents.length === 0 ? <Empty>No rework recorded. When a team redoes work because of a missed or late change, record the actual hours here.</Empty> : (
              <ul className="divide-y rounded-md border text-sm">
                {m.incidents.map((i) => (
                  <li key={i.id} className="space-y-0.5 px-3 py-2">
                    <p><span className="font-medium">{i.hours} h</span> · {humanize(i.category)} · {i.team} · {i.projectKey} / {i.featureName}
                      {i.requirementNumber && <> · <Link className="underline" href={`/requirements/${reqRef(i.requirementNumber)}`}>{reqRef(i.requirementNumber)}</Link></>}
                    </p>
                    <p>{i.description}</p>
                    <p className="text-muted-foreground">Cause: {i.reason}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(new Date(i.occurredOn))} · recorded by {i.createdByName}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Record rework (actual hours)">
            {features.length === 0 ? <Empty>No features available.</Empty> : (
              <ActionForm action={recordReworkAction} submit="Record" resetOnSuccess>
                <Field label="Feature" htmlFor="rw-feature">
                  <select id="rw-feature" name="featureProject" required className={inputCls}>
                    {features.map((f) => <option key={f.id} value={`${f.projectId}:${f.id}`}>{f.projectKey} / {f.name}</option>)}
                  </select>
                </Field>
                <Field label="Requirement (optional)" htmlFor="rw-req" hint="e.g. REQ-12">
                  <input id="rw-req" name="requirementRef" className={inputCls} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Category" htmlFor="rw-cat">
                    <select id="rw-cat" name="category" className={inputCls}>{reworkCategoryEnum.enumValues.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</select>
                  </Field>
                  <Field label="Team" htmlFor="rw-team">
                    <select id="rw-team" name="team" className={inputCls}>{TEAMS.map((t) => <option key={t}>{t}</option>)}</select>
                  </Field>
                  <Field label="Actual hours" htmlFor="rw-hours"><input id="rw-hours" name="hours" type="number" min={0.5} max={1000} step={0.5} required className={inputCls} /></Field>
                  <Field label="Date" htmlFor="rw-date"><input id="rw-date" name="occurredOn" type="date" max={latestDay()} defaultValue={today} required className={inputCls} /></Field>
                </div>
                <Field label="What was redone" htmlFor="rw-desc"><textarea id="rw-desc" name="description" required maxLength={2000} className={textareaCls} /></Field>
                <Field label="Cause" htmlFor="rw-reason"><textarea id="rw-reason" name="reason" required maxLength={2000} className={textareaCls} /></Field>
              </ActionForm>
            )}
          </Section>
        </div>

        <Section title="Proposed pilot targets (not results)">
          <table className="w-full max-w-2xl text-sm">
            <tbody className="divide-y">
              {TARGETS.map(([k, v]) => <tr key={k}><td className="py-1.5">{k}</td><td className="py-1.5 text-muted-foreground">{v}</td></tr>)}
            </tbody>
          </table>
        </Section>
      </div>
    </>
  );
}
