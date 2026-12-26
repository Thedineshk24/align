import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Colour is reserved for state: green = agreed/accepted/acknowledged,
// amber = awaiting review/acknowledgement, red = conflict/warning, neutral otherwise.
const TONES = {
  green: "bg-emerald-50 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-400/20",
  amber: "bg-amber-50 text-amber-900 ring-amber-600/25 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-400/20",
  red: "bg-red-50 text-red-800 ring-red-600/20 dark:bg-red-950/50 dark:text-red-300 dark:ring-red-400/20",
  blue: "bg-sky-50 text-sky-800 ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-400/20",
  neutral: "bg-muted text-muted-foreground ring-border",
} as const;
export type Tone = keyof typeof TONES;

export function Pill({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", TONES[tone], className)}>
      {children}
    </span>
  );
}

const STATUS: Record<string, { tone: Tone; label: string }> = {
  // requirement
  draft: { tone: "neutral", label: "Draft" },
  agreed: { tone: "green", label: "Agreed" },
  in_development: { tone: "blue", label: "In development" },
  done: { tone: "neutral", label: "Done" },
  // change request
  pending_review: { tone: "amber", label: "Pending review" },
  accepted: { tone: "green", label: "Accepted" },
  deferred: { tone: "neutral", label: "Deferred" },
  withdrawn: { tone: "neutral", label: "Withdrawn" },
  // discussions
  open: { tone: "amber", label: "Open" },
  resolved: { tone: "green", label: "Resolved" },
};

export function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? { tone: "neutral" as Tone, label: status };
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

export function PageHeader({
  crumbs,
  title,
  meta,
  actions,
}: {
  crumbs?: { label: string; href?: string }[];
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="border-b px-6 pt-4 pb-3">
      {crumbs && (
        <nav aria-label="Breadcrumb" className="mb-1 text-xs text-muted-foreground">
          {crumbs.map((c, i) => (
            <span key={i}>
              {i > 0 && <span className="mx-1.5">/</span>}
              {c.href ? (
                <Link href={c.href} className="hover:text-foreground hover:underline">
                  {c.label}
                </Link>
              ) : (
                c.label
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold">{title}</h1>
          {meta && <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export function Section({ title, children, aside, className }: { title: ReactNode; children: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed px-3 py-4 text-sm text-muted-foreground">{children}</p>;
}

export function Notice({ tone, children }: { tone: "amber" | "red" | "blue"; children: ReactNode }) {
  const cls = {
    amber: "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100",
    red: "border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100",
    blue: "border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100",
  }[tone];
  return (
    <div role={tone === "red" ? "alert" : undefined} className={cn("rounded-md border px-3 py-2 text-sm", cls)}>
      {children}
    </div>
  );
}

export const inputCls =
  "h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";
export const textareaCls =
  "min-h-20 w-full rounded-md border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export function Field({ label, children, hint, htmlFor }: { label: string; children: ReactNode; hint?: string; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Plain-text rendering: user content is never interpreted as HTML. */
export function Prose({ text, className }: { text: string; className?: string }) {
  return <p className={cn("text-sm leading-relaxed whitespace-pre-wrap", className)}>{text}</p>;
}
