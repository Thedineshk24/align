import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/shared/action-form";
import { Empty, Field, inputCls, PageHeader, Section, textareaCls } from "@/components/shared/ui-bits";
import { buttonVariants } from "@/components/ui/button";
import { hasRole } from "@/features/access";
import { recordDecisionAction } from "@/features/discussions/actions";
import { listDecisions } from "@/features/discussions/queries";
import { listProjects } from "@/features/projects/queries";
import { listRequirements } from "@/features/requirements/queries";
import { formatDateTime, reqRef } from "@/lib/format";
import { requireActor } from "@/lib/session";

export const metadata: Metadata = { title: "Decision log" };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export default async function DecisionsPage({ searchParams }: PageProps<"/decisions">) {
  const sp = await searchParams;
  const actor = await requireActor();
  const [decisions, projects] = await Promise.all([listDecisions(actor), listProjects(actor)]);
  const canRecord = hasRole(actor, "product", "admin");
  const projectId = projects.some((p) => p.id === sp.project) ? one(sp.project) : "";
  const reqs = projectId ? await listRequirements(actor, { projectId }) : [];

  return (
    <>
      <PageHeader title="Decision log" meta={<span>Why things are the way they are. Decisions are separate from comment threads so they stay findable.</span>} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 p-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Section title={`Decisions (${decisions.length})`}>
          {decisions.length === 0 ? <Empty>No decisions recorded yet.</Empty> : (
            <ul className="divide-y rounded-md border">
              {decisions.map((d) => (
                <li key={d.id} className="space-y-1 px-3 py-3 text-sm">
                  <p className="font-medium"><span className="mr-2 font-mono text-xs text-muted-foreground">D-{d.number}</span>{d.description}</p>
                  <p className="text-muted-foreground">Why: {d.reason}</p>
                  <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                    <span>{d.projectKey}</span>
                    {d.requirements.map((n) => <Link key={n} href={`/requirements/${reqRef(n)}`} className="underline">{reqRef(n)}</Link>)}
                    {d.crNumber && <Link href={`/changes/${d.crNumber}`} className="underline">CR-{d.crNumber}</Link>}
                    <span>· {d.ownerName} · {formatDateTime(d.createdAt)}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>
        {canRecord && (
          <Section title="Record a decision">
            <div id="new" />
            <form method="get" className="flex items-end gap-2">
              <label className="flex-1 text-xs">Project
                <select name="project" defaultValue={projectId} className={`${inputCls} mt-1`}>
                  <option value="">Choose…</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
                </select>
              </label>
              <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>Select</button>
            </form>
            {projectId && (
              <ActionForm action={recordDecisionAction} submit="Record decision" resetOnSuccess>
                <input type="hidden" name="projectId" value={projectId} />
                <input type="hidden" name="discussionId" value={one(sp.discussion)} />
                <Field label="Decision" htmlFor="dec-desc"><textarea id="dec-desc" name="description" required maxLength={2000} className={textareaCls} /></Field>
                <Field label="Reason" htmlFor="dec-reason"><textarea id="dec-reason" name="reason" required maxLength={4000} className={textareaCls} /></Field>
                <fieldset>
                  <legend className="text-xs font-medium">Affected requirements</legend>
                  <div className="mt-1 max-h-48 space-y-1 overflow-y-auto">
                    {reqs.map((r) => (
                      <label key={r.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="requirementIds" value={r.id} defaultChecked={r.id === sp.requirement} className="size-4" />
                        <span className="font-mono text-xs text-muted-foreground">{reqRef(r.number)}</span> {r.title}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {sp.discussion && <p className="text-xs text-muted-foreground">The source discussion will be marked resolved.</p>}
              </ActionForm>
            )}
          </Section>
        )}
      </div>
    </>
  );
}
