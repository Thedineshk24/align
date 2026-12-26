import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, Pill, StatusPill } from "@/components/shared/ui-bits";
import { getRequirementPage } from "@/features/requirements/queries";
import { reqRef } from "@/lib/format";
import { refNumber } from "@/lib/refs";
import { requireActor } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ChangesTab } from "./changes-tab";
import { DiscussionTab } from "./discussion-tab";
import { HistoryTab } from "./history-tab";
import { OverviewTab } from "./overview-tab";
import { RequirementSidebar } from "./sidebar";

const TABS = ["overview", "changes", "discussion", "history"] as const;

export async function generateMetadata({ params }: PageProps<"/requirements/[ref]">): Promise<Metadata> {
  return { title: (await params).ref.toUpperCase() };
}

export default async function RequirementPage({ params, searchParams }: PageProps<"/requirements/[ref]">) {
  const [{ ref }, sp] = await Promise.all([params, searchParams]);
  const number = /^REQ-/i.test(ref) ? refNumber(ref) : null;
  if (!number) notFound();
  const actor = await requireActor();
  const page = await getRequirementPage(actor, number);
  if (!page) notFound();
  const tab = (TABS as readonly string[]).includes(String(sp.tab)) ? (sp.tab as (typeof TABS)[number]) : "overview";
  const { req, proj, feat, current, open } = page;
  const openQuestions = page.discussions.filter((d) => d.status === "open").length;
  const href = (t: string) => `/requirements/${reqRef(req.number)}${t === "overview" ? "" : `?tab=${t}`}`;

  return (
    <>
      <PageHeader
        crumbs={[
          { label: proj.key, href: `/projects/${proj.key}` },
          { label: feat.name, href: `/projects/${proj.key}/features/${feat.id}` },
          { label: reqRef(req.number) },
        ]}
        title={current?.title ?? open?.title ?? "Untitled"}
        meta={
          <>
            <StatusPill status={req.status} />
            <span>{current ? `Agreed version ${current.version}` : "No agreed baseline yet"}</span>
            {open && (
              <Link href={`/changes/${open.number}`}>
                <Pill tone={open.status === "pending_review" ? "amber" : "neutral"}>
                  CR-{open.number} {open.kind === "baseline" ? "baseline draft" : open.status === "draft" ? "draft change" : "change pending review"}
                </Pill>
              </Link>
            )}
          </>
        }
      />
      <nav aria-label="Requirement sections" className="flex flex-wrap gap-1 border-b px-6">
        {TABS.map((t) => (
          <Link
            key={t}
            href={href(t)}
            aria-current={tab === t ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-2 py-2 text-sm capitalize text-muted-foreground hover:text-foreground",
              tab === t ? "border-foreground font-medium text-foreground" : "border-transparent",
            )}
          >
            {t}
            {t === "discussion" && openQuestions > 0 && <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">({openQuestions})</span>}
            {t === "changes" && <span className="ml-1 text-xs">({page.changes.length})</span>}
          </Link>
        ))}
      </nav>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 p-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {tab === "overview" && <OverviewTab page={page} />}
          {tab === "changes" && <ChangesTab page={page} />}
          {tab === "discussion" && <DiscussionTab page={page} actorId={actor.id} canDecideRecord={actor.roles.includes("product") || actor.roles.includes("admin")} />}
          {tab === "history" && <HistoryTab page={page} from={sp.from === "" ? null : (refNumber(String(sp.from)) ?? undefined)} to={refNumber(String(sp.to)) ?? undefined} />}
        </div>
        <RequirementSidebar page={page} actor={actor} />
      </div>
    </>
  );
}
