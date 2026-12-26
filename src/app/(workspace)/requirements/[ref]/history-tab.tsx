import Link from "next/link";
import { DiffSummary, DiffView } from "@/components/shared/diff-view";
import { Empty, inputCls, Pill, Section } from "@/components/shared/ui-bits";
import { buttonVariants } from "@/components/ui/button";
import { diffSnapshots } from "@/features/change-requests/diff";
import type { RequirementPage } from "@/features/requirements/queries";
import { formatDateTime, reqRef } from "@/lib/format";

/** `from` is null when "(empty)" was chosen, undefined when nothing was. */
export function HistoryTab({ page, from, to }: { page: RequirementPage; from?: number | null; to?: number }) {
  const { versions, changes, who, req } = page;
  if (!versions.length) return <Empty>No agreed versions yet. History starts when the baseline is accepted.</Empty>;
  const latest = versions[0].version;
  const toV = versions.find((v) => v.version === (to ?? latest)) ?? versions[0];
  const byNumber = (n: number) => versions.find((v) => v.version === n);
  const fromV = from === null ? null : ((from && byNumber(from)) || byNumber(toV.version - 1) || null);
  const crById = new Map(changes.map((c) => [c.id, c]));

  return (
    <div className="space-y-8">
      <Section title="Agreed versions">
        <ol className="space-y-3">
          {versions.map((v) => {
            const cr = crById.get(v.changeRequestId);
            return (
              <li key={v.id} className="flex gap-3 text-sm">
                <span className="w-8 shrink-0 font-mono text-xs text-muted-foreground">v{v.version}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {v.title} {v.id === req.currentVersionId && <Pill tone="green">current</Pill>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Accepted by {who.get(v.acceptedBy)?.name} on {formatDateTime(v.acceptedAt)}
                    {cr && <> · proposed by {who.get(cr.authorId)?.name} in <Link className="underline" href={`/changes/${cr.number}`}>CR-{cr.number}</Link></>}
                    {cr?.afterDevStart && " · after development started"}
                  </p>
                  {cr?.reason && <p className="text-xs">Why: {cr.reason}</p>}
                  {cr?.decisionReason && <p className="text-xs text-muted-foreground">Decision: {cr.decisionReason}</p>}
                </div>
                {v.version > 1 && (
                  <Link href={`/requirements/${reqRef(req.number)}?tab=history&from=${v.version - 1}&to=${v.version}#compare`} className={buttonVariants({ variant: "ghost", size: "xs" })}>
                    Compare with v{v.version - 1}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </Section>

      <Section title="Compare versions">
        <form key={`${fromV?.version}-${toV.version}`} id="compare" className="flex flex-wrap items-end gap-2" method="get">
          <input type="hidden" name="tab" value="history" />
          <label className="text-xs">From
            <select name="from" defaultValue={fromV?.version ?? ""} className={`${inputCls} mt-1 w-24`}>
              <option value="">(empty)</option>
              {versions.map((v) => <option key={v.id} value={v.version}>v{v.version}</option>)}
            </select>
          </label>
          <label className="text-xs">To
            <select name="to" defaultValue={toV.version} className={`${inputCls} mt-1 w-24`}>
              {versions.map((v) => <option key={v.id} value={v.version}>v{v.version}</option>)}
            </select>
          </label>
          <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>Compare</button>
        </form>
        {(() => {
          const diff = diffSnapshots(fromV, toV);
          return (
            <div className="space-y-3 pt-2">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{fromV ? `v${fromV.version}` : "Nothing"} → v{toV.version}</span>
                <DiffSummary diff={diff} />
              </p>
              <DiffView diff={diff} baseline={!fromV} />
            </div>
          );
        })()}
      </Section>
    </div>
  );
}
