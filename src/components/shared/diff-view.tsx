import { ExternalLink } from "lucide-react";
import type { DesignRef } from "@/db/schema";
import { type ChangedPart, type ItemDiff, showBlank, type SnapshotDiff, type TextDiff, type WordOp } from "@/features/change-requests/diff";
import { designSource } from "@/lib/urls";
import { cn } from "@/lib/utils";
import { Pill } from "./ui-bits";

function Removed({ text, className }: { text: string; className?: string }) {
  return (
    <del className={cn("rounded-sm bg-red-100 box-decoration-clone px-0.5 text-red-900 dark:bg-red-900/50 dark:text-red-200", className)}>
      <span className="sr-only">[removed: </span>
      {text}
      <span className="sr-only">]</span>
    </del>
  );
}

function Added({ text, className }: { text: string; className?: string }) {
  return (
    <ins className={cn("rounded-sm bg-emerald-100 box-decoration-clone px-0.5 text-emerald-950 no-underline dark:bg-emerald-900/60 dark:text-emerald-100", className)}>
      <span className="sr-only">[added: </span>
      {text}
      <span className="sr-only">]</span>
    </ins>
  );
}

function Words({ words }: { words: WordOp[] }) {
  // Nothing kept in between: the old text, then the new text below it.
  if (words.length === 2 && words[0].op === "del" && words[1].op === "add")
    return (
      <>
        <Removed text={words[0].text} className="block w-fit" />
        <Added text={words[1].text} className="mt-1 block w-fit" />
      </>
    );
  return (
    <>
      {words.map((w, i) =>
        w.op === "eq" ? (
          <span key={i}>{w.text}</span>
        ) : w.op === "del" ? (
          // A line through a lone space would look like a removed hyphen.
          <Removed key={i} text={showBlank(w.text)} className={w.text.trim() ? undefined : "no-underline"} />
        ) : (
          <span key={i}>
            {words[i - 1]?.op === "del" && !/\s$/.test(words[i - 1].text) && " "}
            <Added text={showBlank(w.text)} />
          </span>
        ),
      )}
    </>
  );
}

const MARK = {
  added: { sign: "+", label: "Added", cls: "border-l-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30" },
  removed: { sign: "−", label: "Removed", cls: "border-l-red-500 bg-red-50/60 dark:bg-red-950/30" },
  modified: { sign: "~", label: "Modified", cls: "border-l-amber-500 bg-amber-50/60 dark:bg-amber-950/30" },
  unchanged: { sign: "", label: "Unchanged", cls: "border-l-transparent" },
} as const;

function TextBlock({ label, d, baseline }: { label: string; d: TextDiff; baseline: boolean }) {
  if (!d.after && !d.before) return null;
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</h3>
        {d.changed && !baseline && <Pill tone="amber">Changed</Pill>}
      </div>
      <p className={cn("rounded-md border-l-2 px-3 py-2 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap", d.changed && !baseline ? MARK.modified.cls : "border-l-transparent bg-muted/40")}>
        {d.changed && !baseline ? <Words words={d.words} /> : d.after}
      </p>
    </div>
  );
}

function Item({ kind, children }: { kind: ItemDiff<unknown>["kind"]; children: React.ReactNode }) {
  const m = MARK[kind];
  return (
    <li className={cn("flex gap-2 rounded-sm border-l-2 px-2 py-1.5 text-sm", m.cls)}>
      <span aria-hidden className="w-3 shrink-0 font-mono text-muted-foreground">
        {m.sign}
      </span>
      {kind !== "unchanged" && <span className="sr-only">{m.label}: </span>}
      <div className={cn("min-w-0 flex-1 wrap-anywhere", kind === "removed" && "text-muted-foreground line-through")}>{children}</div>
    </li>
  );
}

export function DesignRefLine({ r }: { r: DesignRef }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium wrap-anywhere underline-offset-2 hover:underline">
        {r.label}
        <ExternalLink className="size-3" aria-hidden />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      <span className="text-xs break-all text-muted-foreground">{designSource(r.url)}</span>
      {r.figmaVersion && <Pill className="whitespace-normal wrap-anywhere">Baseline: {r.figmaVersion}</Pill>}
      {r.screenshotUrl && (
        <a href={r.screenshotUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground underline">
          screenshot
        </a>
      )}
      {r.note && <span className="text-xs text-muted-foreground">{r.note}</span>}
    </span>
  );
}

const DESIGN_FIELD_LABEL: Record<string, string> = {
  url: "link",
  label: "label",
  screenshotUrl: "screenshot",
  note: "note",
};

/** Which fields of a design reference changed, with a way back to the previous design. */
function DesignRefChange({ d }: { d: ItemDiff<DesignRef> }) {
  if (d.kind !== "modified") return null;
  return (
    <p className="mt-0.5 text-xs text-amber-800 dark:text-amber-300">
      Changed:{" "}
      {d.fields
        ?.map((f) =>
          f === "figmaVersion"
            ? `agreed version (${d.before?.figmaVersion || "none"} → ${d.after?.figmaVersion || "none"})`
            : (DESIGN_FIELD_LABEL[f] ?? f),
        )
        .join(", ")}
      {d.fields?.includes("label") && ` · Previous label: ${d.before?.label}`}
      {d.fields?.includes("note") && ` · Previous note: ${d.before?.note || "none"}`}
      {d.before && d.fields?.includes("url") && (
        <>
          {" · "}
          <a href={d.before.url} target="_blank" rel="noopener noreferrer" className="underline">
            Previous link ({designSource(d.before.url)})
          </a>
        </>
      )}
      {d.before?.screenshotUrl && d.fields?.includes("screenshotUrl") && (
        <>
          {" · "}
          <a href={d.before.screenshotUrl} target="_blank" rel="noopener noreferrer" className="underline">
            Previous screenshot
          </a>
        </>
      )}
    </p>
  );
}

function Parts({ parts }: { parts: ChangedPart[] }) {
  return (
    <ul className="space-y-1">
      {parts.map((p, i) => (
        <Item key={i} kind={p.kind}>
          {/* inline-block keeps the label itself from being struck through on removed parts */}
          <span className="inline-block w-full text-xs text-muted-foreground">{p.label}</span>
          {p.design ? (
            <>
              <DesignRefLine r={(p.design.after ?? p.design.before)!} />
              <DesignRefChange d={p.design} />
            </>
          ) : (
            <span className="whitespace-pre-wrap">{p.words ? <Words words={p.words} /> : p.text}</span>
          )}
        </Item>
      ))}
    </ul>
  );
}

const SHOWN = 3;

/** Only what changed, for lists: the first few parts, the rest one click away. */
export function ChangedParts({ parts }: { parts: ChangedPart[] }) {
  if (!parts.length) return null;
  const rest = parts.slice(SHOWN);
  return (
    <div className="space-y-1">
      <Parts parts={parts.slice(0, SHOWN)} />
      {rest.length > 0 && (
        <details className="space-y-1">
          <summary className="cursor-pointer px-2 text-xs text-muted-foreground hover:text-foreground">Show {rest.length} more</summary>
          <Parts parts={rest} />
        </details>
      )}
    </div>
  );
}

/** Field-by-field comparison. Baselines (no previous version) render as plain content. */
export function DiffView({ diff, baseline = false }: { diff: SnapshotDiff; baseline?: boolean }) {
  return (
    <div className="space-y-5">
      <TextBlock label="Title" d={diff.title} baseline={baseline} />
      <TextBlock label="Business rule" d={diff.businessRule} baseline={baseline} />
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Acceptance criteria</h3>
          {diff.reordered && !baseline && <Pill tone="amber">Order changed</Pill>}
        </div>
        <ol className="space-y-1">
          {diff.criteria.map((c, i) => (
            <Item key={i} kind={baseline ? "unchanged" : c.kind}>
              <span className="whitespace-pre-wrap">
                {c.kind === "modified" && c.words ? <Words words={c.words} /> : ((c.after ?? c.before) as { text: string }).text}
              </span>
            </Item>
          ))}
        </ol>
      </div>
      <div className="space-y-1">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Design references</h3>
        {diff.designRefs.length === 0 ? (
          <p className="text-sm text-muted-foreground">None.</p>
        ) : (
          <ul className="space-y-1">
            {diff.designRefs.map((d, i) => (
              <Item key={i} kind={baseline ? "unchanged" : d.kind}>
                <DesignRefLine r={(d.after ?? d.before)!} />
                <DesignRefChange d={d} />
              </Item>
            ))}
          </ul>
        )}
      </div>
      <TextBlock label="Notes" d={diff.notes} baseline={baseline} />
    </div>
  );
}

export function DiffSummary({ diff }: { diff: SnapshotDiff }) {
  const { added, removed, modified } = diff.summary;
  if (!diff.changed) return <Pill>No differences</Pill>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {added > 0 && <Pill tone="green">+{added} added</Pill>}
      {removed > 0 && <Pill tone="red">−{removed} removed</Pill>}
      {modified > 0 && <Pill tone="amber">~{modified} modified</Pill>}
    </span>
  );
}
