import Link from "next/link";
import type { RequirementRow } from "@/features/requirements/queries";
import { crRef, formatDate, reqRef } from "@/lib/format";
import { Empty, Pill, StatusPill } from "./ui-bits";

export function RequirementTable({ rows, showProject = false, showFeature = true }: { rows: RequirementRow[]; showProject?: boolean; showFeature?: boolean }) {
  if (!rows.length) return <Empty>No requirements yet.</Empty>;
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">ID</th>
            <th scope="col" className="px-3 py-2 font-medium">Title</th>
            {showProject && <th scope="col" className="px-3 py-2 font-medium">Project</th>}
            {showFeature && <th scope="col" className="px-3 py-2 font-medium">Feature</th>}
            <th scope="col" className="px-3 py-2 font-medium">Status</th>
            <th scope="col" className="px-3 py-2 font-medium">Agreed</th>
            <th scope="col" className="px-3 py-2 font-medium">Pending change</th>
            <th scope="col" className="px-3 py-2 font-medium">Owner</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Questions</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Updated</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-muted/30">
              <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-muted-foreground">{reqRef(r.number)}</td>
              <td className="max-w-md px-3 py-2">
                <Link href={`/requirements/${reqRef(r.number)}`} className="font-medium hover:underline">
                  {r.title}
                </Link>
              </td>
              {showProject && <td className="px-3 py-2 text-muted-foreground">{r.projectKey}</td>}
              {showFeature && <td className="px-3 py-2 text-muted-foreground">{r.featureName}</td>}
              <td className="px-3 py-2"><StatusPill status={r.status} /></td>
              <td className="px-3 py-2 text-muted-foreground">{r.version ? `v${r.version}` : "—"}</td>
              <td className="px-3 py-2">
                {r.openCrNumber ? (
                  <Link href={`/changes/${r.openCrNumber}`} className="hover:underline">
                    <Pill tone={r.openCrStatus === "pending_review" ? "amber" : "neutral"}>
                      {crRef(r.openCrNumber)} · {r.openCrKind === "baseline" ? "baseline" : r.openCrStatus === "draft" ? "draft" : "review"}
                    </Pill>
                  </Link>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{r.ownerName}</td>
              <td className="px-3 py-2 text-right">{r.openQuestions > 0 ? <Pill tone="amber">{r.openQuestions}</Pill> : <span className="text-muted-foreground">0</span>}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap text-muted-foreground">{formatDate(r.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
