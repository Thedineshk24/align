import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/shared/action-form";
import { Field, inputCls, Notice, PageHeader, textareaCls } from "@/components/shared/ui-bits";
import { hasRole } from "@/features/access";
import { getProjectPage } from "@/features/projects/queries";
import { createRequirementAction } from "@/features/requirements/actions";
import { requireActor } from "@/lib/session";

export const metadata: Metadata = { title: "New requirement" };

export default async function NewRequirementPage({ params, searchParams }: PageProps<"/projects/[key]/requirements/new">) {
  const [{ key }, sp] = await Promise.all([params, searchParams]);
  const actor = await requireActor();
  const page = await getProjectPage(actor, key);
  if (!page) notFound();
  const preselected = typeof sp.feature === "string" ? sp.feature : undefined;
  const others = page.members.filter((m) => m.id !== actor.id);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Projects", href: "/projects" }, { label: page.proj.key, href: `/projects/${page.proj.key}` }, { label: "New requirement" }]}
        title="New requirement"
        meta={<span>Creates a draft baseline. Nothing is agreed until the owner accepts it.</span>}
      />
      <div className="max-w-2xl p-6">
        {!hasRole(actor, "product", "admin") ? (
          <Notice tone="amber">Only Product can create requirements. You can propose changes on existing ones.</Notice>
        ) : others.length === page.members.length ? (
          <Notice tone="amber">
            You would own the requirement, so you need to be a member. Add yourself to this project first, under{" "}
            <Link href="/settings/members" className="font-medium underline">Members</Link>.
          </Notice>
        ) : page.features.length === 0 ? (
          <Notice tone="amber">Create a feature first.</Notice>
        ) : (
          <ActionForm action={createRequirementAction} submit="Create draft">
            <input type="hidden" name="projectId" value={page.proj.id} />
            <Field label="Feature" htmlFor="r-feature">
              <select id="r-feature" name="featureId" defaultValue={preselected} required className={inputCls}>
                {page.features.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </Field>
            <Field label="Title" htmlFor="r-title">
              <input id="r-title" name="title" required maxLength={200} className={inputCls} placeholder="Workshop price validation" />
            </Field>
            <Field label="Business rule" htmlFor="r-rule" hint="The rule itself, in plain language. Versioned separately from the criteria.">
              <textarea id="r-rule" name="businessRule" required maxLength={5000} className={textareaCls} />
            </Field>
            <Field label="Acceptance criteria" htmlFor="r-criteria" hint="One criterion per line. Each becomes an individually tracked item.">
              <textarea id="r-criteria" name="criteria" required className={`${textareaCls} min-h-28 font-mono text-xs`} />
            </Field>
            <Field label="Supplementary notes (optional)" htmlFor="r-notes">
              <textarea id="r-notes" name="notes" maxLength={10000} className={textareaCls} />
            </Field>
            <fieldset className="space-y-1">
              <legend className="text-xs font-medium">Stakeholders</legend>
              <p className="text-xs text-muted-foreground">They are notified of changes and asked to acknowledge them. You are the owner.</p>
              <div className="grid gap-1 sm:grid-cols-2">
                {others.map((m) => (
                  <label key={m.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="stakeholderIds" value={m.id} defaultChecked className="size-4" />
                    {m.name} <span className="text-xs text-muted-foreground">{m.roles.join(", ")}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </ActionForm>
        )}
      </div>
    </>
  );
}
