import Link from "next/link";
import { DiffView } from "@/components/shared/diff-view";
import { Empty, Notice, Prose, Section } from "@/components/shared/ui-bits";
import { diffSnapshots } from "@/features/change-requests/diff";
import type { RequirementPage } from "@/features/requirements/queries";
import { formatDateTime, reqRef } from "@/lib/format";
import { AiReviewPanel } from "./ai-review-panel";

export function OverviewTab({ page }: { page: RequirementPage }) {
  const { current, open, req } = page;
  const questions = page.discussions.filter((d) => d.status === "open");
  return (
    <div className="space-y-8">
      {!current && open && (
        <Notice tone="amber">
          This requirement has no agreed baseline yet. The draft below is{" "}
          <Link className="font-medium underline" href={`/changes/${open.number}`}>CR-{open.number}</Link>: refine it there, then the owner agrees the baseline.
        </Notice>
      )}
      {current && open && (
        <Notice tone="amber">
          <Link className="font-medium underline" href={`/changes/${open.number}`}>CR-{open.number}</Link> proposes a{" "}
          {open.kind === "design" ? "design" : "requirement"} change ({open.status === "draft" ? "draft" : "pending review"}). Until it is accepted, version {current.version} below is what everyone builds and tests against.
        </Notice>
      )}

      {current ? (
        <div className="space-y-6">
          <Section title="Business rule"><Prose text={current.businessRule} className="rounded-md bg-muted/40 px-3 py-2" /></Section>
          <Section title={`Acceptance criteria (${current.acceptanceCriteria.length})`}>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm marker:text-muted-foreground">
              {current.acceptanceCriteria.map((c) => <li key={c.id} className="pl-1">{c.text}</li>)}
            </ol>
          </Section>
          {current.notes && <Section title="Notes"><Prose text={current.notes} /></Section>}
          <p className="text-xs text-muted-foreground">
            Version {current.version} agreed by {page.who.get(current.acceptedBy)?.name} on {formatDateTime(current.acceptedAt)}.
          </p>
        </div>
      ) : open ? (
        <DiffView diff={diffSnapshots(null, open)} baseline />
      ) : null}

      <Section title={`Open questions (${questions.length})`} aside={<Link href={`/requirements/${reqRef(req.number)}?tab=discussion`} className="text-xs hover:underline">All discussion</Link>}>
        {questions.length === 0 ? <Empty>No open questions.</Empty> : (
          <ul className="space-y-2 text-sm">
            {questions.slice(0, 5).map((q) => (
              <li key={q.id}>
                <Link href={`/requirements/${reqRef(req.number)}?tab=discussion#d-${q.id}`} className="line-clamp-2 hover:underline">{q.body}</Link>
                <p className="text-xs text-muted-foreground">{page.who.get(q.authorId)?.name}{q.assigneeId ? ` → ${page.who.get(q.assigneeId)?.name}` : ""}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Recent decisions" aside={<Link href="/decisions" className="text-xs hover:underline">Decision log</Link>}>
        {page.decisions.length === 0 ? <Empty>No decisions recorded for this requirement.</Empty> : (
          <ul className="space-y-3 text-sm">
            {page.decisions.slice(0, 5).map((d) => (
              <li key={d.id} className="border-l-2 border-foreground/20 pl-3">
                <p className="font-medium">D-{d.number}: {d.description}</p>
                <p className="text-muted-foreground">Why: {d.reason}</p>
                <p className="text-xs text-muted-foreground">{page.who.get(d.ownerId)?.name} · {formatDateTime(d.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <AiReviewPanel page={page} />
    </div>
  );
}
