import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/shared/action-form";
import { RequirementTable } from "@/components/shared/requirement-table";
import { Empty, Field, inputCls, PageHeader, Pill, Section } from "@/components/shared/ui-bits";
import { buttonVariants } from "@/components/ui/button";
import { hasRole } from "@/features/access";
import { createFeatureAction } from "@/features/admin/actions";
import { listChangeRequests } from "@/features/change-requests/queries";
import { getProjectPage } from "@/features/projects/queries";
import { listRequirements } from "@/features/requirements/queries";
import { crRef, formatDateTime, humanize, reqRef } from "@/lib/format";
import { requireActor } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/projects/[key]">): Promise<Metadata> {
  return { title: (await params).key.toUpperCase() };
}

export default async function ProjectPage({ params }: PageProps<"/projects/[key]">) {
  const { key } = await params;
  const actor = await requireActor();
  const page = await getProjectPage(actor, key);
  if (!page) notFound();
  const { proj, features, members, questions, who } = page;
  const [requirements, pending] = await Promise.all([
    listRequirements(actor, { projectId: proj.id }),
    listChangeRequests(actor, { projectId: proj.id, status: "open" }),
  ]);
  const canAuthor = hasRole(actor, "product", "admin");

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Projects", href: "/projects" }, { label: proj.key }]}
        title={proj.name}
        meta={<><span>Owner: {who.get(proj.ownerId)?.name}</span>{proj.description && <span>· {proj.description}</span>}</>}
        actions={
          canAuthor && features.length > 0 ? (
            <Link href={`/projects/${proj.key}/requirements/new`} className={buttonVariants({ size: "sm" })}>New requirement</Link>
          ) : undefined
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 p-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-8">
          <Section title="Features">
            {features.length === 0 ? (
              <Empty>No features yet.{canAuthor ? " Create one to start adding requirements." : ""}</Empty>
            ) : (
              <ul className="divide-y rounded-md border">
                {features.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Link href={`/projects/${proj.key}/features/${f.id}`} className="font-medium hover:underline">{f.name}</Link>
                      {f.description && <p className="truncate text-xs text-muted-foreground">{f.description}</p>}
                    </div>
                    <span className="text-xs text-muted-foreground">{f.requirements} requirements</span>
                    {f.openChanges > 0 && <Pill tone="amber">{f.openChanges} open changes</Pill>}
                  </li>
                ))}
              </ul>
            )}
            {canAuthor && (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Add a feature</summary>
                <ActionForm action={createFeatureAction} submit="Create feature" resetOnSuccess className="mt-2 max-w-lg">
                  <input type="hidden" name="projectId" value={proj.id} />
                  <Field label="Name" htmlFor="f-name"><input id="f-name" name="name" required maxLength={120} className={inputCls} /></Field>
                  <Field label="Description" htmlFor="f-desc"><input id="f-desc" name="description" maxLength={2000} className={inputCls} /></Field>
                </ActionForm>
              </details>
            )}
          </Section>
          <Section title={`Requirements (${requirements.length})`}>
            <RequirementTable rows={requirements} />
          </Section>
        </div>
        <aside className="space-y-8">
          <Section title={`Pending changes (${pending.length})`}>
            {pending.length === 0 ? <Empty>None.</Empty> : (
              <ul className="space-y-1.5 text-sm">
                {pending.map((c) => (
                  <li key={c.id}>
                    <Link href={`/changes/${c.number}`} className="hover:underline">{crRef(c.number)} · {reqRef(c.requirementNumber)}: {c.title}</Link>
                    <p className="text-xs text-muted-foreground">{humanize(c.status)} · {c.kind}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={`Unresolved questions (${questions.length})`}>
            {questions.length === 0 ? <Empty>None.</Empty> : (
              <ul className="space-y-2 text-sm">
                {questions.map((q) => (
                  <li key={q.id}>
                    <Link href={`/requirements/${reqRef(q.requirementNumber)}?tab=discussion#d-${q.id}`} className="line-clamp-2 hover:underline">{q.body}</Link>
                    <p className="text-xs text-muted-foreground">{reqRef(q.requirementNumber)}{q.assigneeId ? ` · for ${who.get(q.assigneeId)?.name}` : ""} · {formatDateTime(q.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={`Team (${members.length})`}>
            <ul className="space-y-1 text-sm">
              {members.map((m) => (
                <li key={m.id} className="flex justify-between gap-2">
                  <span>{m.name}</span>
                  <span className="text-xs text-muted-foreground">{m.roles.join(", ")}</span>
                </li>
              ))}
            </ul>
          </Section>
        </aside>
      </div>
    </>
  );
}
