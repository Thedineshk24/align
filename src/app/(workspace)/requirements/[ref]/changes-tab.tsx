import Link from "next/link";
import { Empty, Pill, StatusPill } from "@/components/shared/ui-bits";
import type { RequirementPage } from "@/features/requirements/queries";
import { formatDateTime } from "@/lib/format";

export function ChangesTab({ page }: { page: RequirementPage }) {
  if (!page.changes.length) return <Empty>No change requests.</Empty>;
  const versionOf = new Map(page.versions.map((v) => [v.id, v.version]));
  return (
    <ul className="divide-y rounded-md border">
      {page.changes.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
          <StatusPill status={c.status} />
          <Link href={`/changes/${c.number}`} className="min-w-0 flex-1 font-medium hover:underline">
            CR-{c.number}: {c.kind === "baseline" ? "Baseline" : c.kind === "design" ? "Design change" : "Requirement change"} — {c.title}
          </Link>
          {c.afterDevStart && <Pill tone="red">after dev start</Pill>}
          <span className="text-xs text-muted-foreground">
            {c.resultingVersionId ? `→ v${versionOf.get(c.resultingVersionId)} · ` : ""}
            {page.who.get(c.authorId)?.name} · {formatDateTime(c.decidedAt ?? c.updatedAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}
