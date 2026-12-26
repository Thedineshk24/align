import { ActionForm } from "@/components/shared/action-form";
import { Empty, Pill, Section } from "@/components/shared/ui-bits";
import { convertFindingAction, dismissFindingAction, runAiReviewAction } from "@/features/ai-review/actions";
import { aiConfig } from "@/features/ai-review/config";
import type { RequirementPage } from "@/features/requirements/queries";
import { formatDateTime, humanize } from "@/lib/format";
import { requireActor } from "@/lib/session";

export async function AiReviewPanel({ page }: { page: RequirementPage }) {
  const ai = aiConfig();
  const enabled = ai !== null;
  const { orgKind } = await requireActor();
  const latest = page.reviews[0];
  const open = page.reviews.flatMap((r) => r.findings.filter((f) => f.status === "open").map((f) => ({ ...f, review: r })));
  return (
    <Section
      title="AI requirement review"
      aside={enabled ? (
        <ActionForm action={runAiReviewAction} submit="Run review" variant="outline" size="xs">
          <input type="hidden" name="requirementId" value={page.req.id} />
        </ActionForm>
      ) : undefined}
    >
      {ai && orgKind !== "private" && (
        <p className="text-xs text-muted-foreground">
          This text is sent to {ai.provider === "gemini" ? "Google Gemini" : "Azure OpenAI"}. Don’t include anything confidential.
        </p>
      )}
      {!enabled && (
        <Empty>
          Live analysis is disabled: no approved AI provider is configured for this environment. Requirements and changes work normally without it.
        </Empty>
      )}
      {latest && (
        <p className="text-xs text-muted-foreground">
          Last run {formatDateTime(latest.createdAt)} on {latest.changeRequestId ? `proposal revision ${latest.crRevision}` : "the agreed version"} ·{" "}
          {latest.ok ? `${latest.findings.length} finding(s)` : "failed"} · findings are suggestions only; people decide.
        </p>
      )}
      {open.length > 0 && (
        <ul className="space-y-2">
          {open.map((f) => (
            <li key={f.id} className="rounded-md border px-3 py-2 text-sm">
              <div className="mb-1 flex flex-wrap items-center gap-1.5">
                <Pill tone={f.severity === "high" ? "red" : f.severity === "medium" ? "amber" : "neutral"}>{f.severity}</Pill>
                <Pill>{humanize(f.category)}</Pill>
                {f.relatedRequirement && <Pill>{f.relatedRequirement}</Pill>}
              </div>
              <p>{f.description}</p>
              <p className="mt-1 text-muted-foreground">Suggested clarification: {f.suggestion}</p>
              <div className="mt-2 flex gap-2">
                <ActionForm action={convertFindingAction} submit="Add to discussion" variant="outline" size="xs" hideSuccess>
                  <input type="hidden" name="findingId" value={f.id} />
                </ActionForm>
                <ActionForm action={dismissFindingAction} submit="Dismiss" variant="ghost" size="xs" hideSuccess>
                  <input type="hidden" name="findingId" value={f.id} />
                </ActionForm>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
