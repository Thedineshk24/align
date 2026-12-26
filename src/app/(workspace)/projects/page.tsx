import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/shared/action-form";
import { Empty, Field, inputCls, PageHeader, Pill, Section } from "@/components/shared/ui-bits";
import { isAdmin } from "@/features/access";
import { createProjectAction } from "@/features/admin/actions";
import { getMembersAdmin } from "@/features/admin/queries";
import { listProjects } from "@/features/projects/queries";
import { requireActor } from "@/lib/session";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage() {
  const actor = await requireActor();
  const projects = await listProjects(actor);
  const admin = isAdmin(actor) ? await getMembersAdmin(actor) : null;
  return (
    <>
      <PageHeader title="Projects" />
      <div className="space-y-8 p-6">
        {projects.length === 0 ? (
          <Empty>{admin ? "No projects yet. Create the first one below." : "You are not a member of any project yet. Ask an administrator to add you."}</Empty>
        ) : (
          <ul className="divide-y rounded-md border">
            {projects.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
                <span className="w-16 font-mono text-xs text-muted-foreground">{p.key}</span>
                <div className="min-w-0 flex-1">
                  <Link href={`/projects/${p.key}`} className="font-medium hover:underline">{p.name}</Link>
                  {p.description && <p className="truncate text-xs text-muted-foreground">{p.description}</p>}
                </div>
                <span className="text-xs text-muted-foreground">{p.requirements} requirements · {p.members} members</span>
                {p.openChanges > 0 && <Pill tone="amber">{p.openChanges} open changes</Pill>}
                {p.openQuestions > 0 && <Pill tone="amber">{p.openQuestions} open questions</Pill>}
              </li>
            ))}
          </ul>
        )}
        {admin && (
          <Section title="New project (admin)">
            <ActionForm action={createProjectAction} submit="Create project" resetOnSuccess className="max-w-xl">
              <div className="grid gap-3 sm:grid-cols-[120px_1fr]">
                <Field label="Key" htmlFor="p-key"><input id="p-key" name="key" required maxLength={10} placeholder="EVT" className={inputCls} /></Field>
                <Field label="Name" htmlFor="p-name"><input id="p-name" name="name" required maxLength={120} className={inputCls} /></Field>
              </div>
              <Field label="Description" htmlFor="p-desc"><input id="p-desc" name="description" maxLength={2000} className={inputCls} /></Field>
              <Field label="Project owner" htmlFor="p-owner" hint="Can accept or defer changes on every requirement in the project.">
                <select id="p-owner" name="ownerId" required className={inputCls}>
                  {admin.users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.roles.join(", ") || "no roles"})</option>)}
                </select>
              </Field>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
