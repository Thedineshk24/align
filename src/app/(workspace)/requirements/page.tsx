import type { Metadata } from "next";
import { RequirementTable } from "@/components/shared/requirement-table";
import { inputCls, PageHeader } from "@/components/shared/ui-bits";
import { buttonVariants } from "@/components/ui/button";
import { listProjects } from "@/features/projects/queries";
import { listRequirements } from "@/features/requirements/queries";
import { requireActor } from "@/lib/session";

export const metadata: Metadata = { title: "All requirements" };
const STATUSES = ["draft", "agreed", "in_development", "done"];

export default async function AllRequirementsPage({ searchParams }: PageProps<"/requirements">) {
  const sp = await searchParams;
  const actor = await requireActor();
  const q = typeof sp.q === "string" ? sp.q : "";
  const status = typeof sp.status === "string" && STATUSES.includes(sp.status) ? sp.status : "";
  const projects = await listProjects(actor);
  const projectId = typeof sp.project === "string" && projects.some((p) => p.id === sp.project) ? sp.project : "";
  const rows = await listRequirements(actor, { q, status, projectId: projectId || undefined });
  return (
    <>
      <PageHeader title="All requirements" meta={<span>{rows.length} shown</span>} />
      <div className="space-y-4 p-6">
        <form role="search" className="flex flex-wrap items-end gap-2" method="get">
          <label className="text-xs">Search<input name="q" defaultValue={q} placeholder="Title, rule or REQ-12" className={`${inputCls} mt-1 w-64`} /></label>
          <label className="text-xs">Project
            <select name="project" defaultValue={projectId} className={`${inputCls} mt-1 w-40`}>
              <option value="">All</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.key}</option>)}
            </select>
          </label>
          <label className="text-xs">Status
            <select name="status" defaultValue={status} className={`${inputCls} mt-1 w-40`}>
              <option value="">Any</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
            </select>
          </label>
          <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>Filter</button>
        </form>
        <RequirementTable rows={rows} showProject />
      </div>
    </>
  );
}
