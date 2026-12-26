import { ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RequirementTable } from "@/components/shared/requirement-table";
import { Empty, PageHeader, Section } from "@/components/shared/ui-bits";
import { buttonVariants } from "@/components/ui/button";
import { hasRole } from "@/features/access";
import { getFeatureWorkItems, getProjectPage } from "@/features/projects/queries";
import { listRequirements } from "@/features/requirements/queries";
import { reqRef } from "@/lib/format";
import { requireActor } from "@/lib/session";

export const metadata: Metadata = { title: "Feature" };

export default async function FeaturePage({ params }: PageProps<"/projects/[key]/features/[featureId]">) {
  const { key, featureId } = await params;
  const actor = await requireActor();
  const page = await getProjectPage(actor, key);
  const feat = page?.features.find((f) => f.id === featureId);
  if (!page || !feat) notFound();
  const [rows, workItems] = await Promise.all([listRequirements(actor, { featureId }), getFeatureWorkItems(featureId)]);
  const designRefs = rows.reduce((n, r) => n + r.designRefCount, 0);
  const openQuestions = rows.reduce((n, r) => n + r.openQuestions, 0);
  const pending = rows.filter((r) => r.openCrNumber).length;

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Projects", href: "/projects" }, { label: page.proj.key, href: `/projects/${page.proj.key}` }, { label: feat.name }]}
        title={feat.name}
        meta={<span>{feat.description || "No description."} · {rows.length} requirements · {designRefs} design references · {pending} pending changes · {openQuestions} open questions</span>}
        actions={hasRole(actor, "product", "admin") ? (
          <Link href={`/projects/${page.proj.key}/requirements/new?feature=${feat.id}`} className={buttonVariants({ size: "sm" })}>New requirement</Link>
        ) : undefined}
      />
      <div className="space-y-8 p-6">
        <Section title="Requirements">
          <RequirementTable rows={rows} showFeature={false} />
        </Section>
        <Section title={`Azure DevOps work items (${workItems.length})`}>
          {workItems.length === 0 ? <Empty>No work items linked to this feature&apos;s requirements.</Empty> : (
            <ul className="divide-y rounded-md border text-sm">
              {workItems.map((w) => (
                <li key={w.id} className="flex items-center gap-3 px-3 py-2">
                  <a href={w.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-xs hover:underline">
                    #{w.adoId} <ExternalLink className="size-3" aria-hidden /><span className="sr-only">(opens Azure DevOps)</span>
                  </a>
                  <span className="min-w-0 flex-1 truncate">{w.title || <span className="text-muted-foreground">Untitled</span>}</span>
                  <span className="text-xs text-muted-foreground">{w.type} {w.relation}</span>
                  <Link href={`/requirements/${reqRef(w.requirementNumber)}`} className="text-xs hover:underline">{reqRef(w.requirementNumber)}</Link>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </>
  );
}
