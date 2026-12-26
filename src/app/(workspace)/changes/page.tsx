import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader, Pill, StatusPill } from "@/components/shared/ui-bits";
import { listChangeRequests } from "@/features/change-requests/queries";
import { formatDateTime, reqRef } from "@/lib/format";
import { requireActor } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Change requests" };
const FILTERS = [
  { key: "open", label: "Open" },
  { key: "accepted", label: "Accepted" },
  { key: "deferred", label: "Deferred" },
  { key: "withdrawn", label: "Withdrawn" },
  { key: "all", label: "All" },
];

export default async function ChangesPage({ searchParams }: PageProps<"/changes">) {
  const sp = await searchParams;
  const actor = await requireActor();
  const status = FILTERS.some((f) => f.key === sp.status) ? String(sp.status) : "open";
  const rows = await listChangeRequests(actor, { status: status === "all" ? undefined : status });
  return (
    <>
      <PageHeader title="Change requests" />
      <nav aria-label="Filter" className="flex flex-wrap gap-1 border-b px-6">
        {FILTERS.map((f) => (
          <Link key={f.key} href={`/changes?status=${f.key}`} aria-current={status === f.key ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-2 py-2 text-sm text-muted-foreground hover:text-foreground", status === f.key ? "border-foreground font-medium text-foreground" : "border-transparent")}>
            {f.label}
          </Link>
        ))}
      </nav>
      <div className="p-6">
        {rows.length === 0 ? <Empty>No change requests here.</Empty> : (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">CR</th>
                  <th scope="col" className="px-3 py-2 font-medium">Requirement</th>
                  <th scope="col" className="px-3 py-2 font-medium">Title</th>
                  <th scope="col" className="px-3 py-2 font-medium">Kind</th>
                  <th scope="col" className="px-3 py-2 font-medium">Status</th>
                  <th scope="col" className="px-3 py-2 font-medium">Acks</th>
                  <th scope="col" className="px-3 py-2 font-medium">Author</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-mono text-xs"><Link href={`/changes/${c.number}`} className="hover:underline">CR-{c.number}</Link></td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{c.projectKey} · {reqRef(c.requirementNumber)}</td>
                    <td className="max-w-md px-3 py-2"><Link href={`/changes/${c.number}`} className="font-medium hover:underline">{c.title}</Link></td>
                    <td className="px-3 py-2 whitespace-nowrap">{c.kind}{c.afterDevStart && <Pill tone="red" className="ml-1">after dev</Pill>}</td>
                    <td className="px-3 py-2"><StatusPill status={c.status} /></td>
                    <td className="px-3 py-2 whitespace-nowrap">{c.totalAcks ? (c.pendingAcks ? <Pill tone="amber">{c.totalAcks - c.pendingAcks}/{c.totalAcks}</Pill> : <Pill tone="green">{c.totalAcks}/{c.totalAcks}</Pill>) : <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{c.authorName}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-muted-foreground">{formatDateTime(c.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
