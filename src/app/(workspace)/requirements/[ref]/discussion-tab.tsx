import Link from "next/link";
import { ActionForm } from "@/components/shared/action-form";
import { Empty, Field, inputCls, Pill, Prose, StatusPill, textareaCls } from "@/components/shared/ui-bits";
import { buttonVariants } from "@/components/ui/button";
import { createDiscussionAction, replyAction, setResolvedAction } from "@/features/discussions/actions";
import type { RequirementPage } from "@/features/requirements/queries";
import { formatDateTime } from "@/lib/format";

export function DiscussionTab({ page, actorId, canDecideRecord }: { page: RequirementPage; actorId: string; canDecideRecord: boolean }) {
  const { req, current, members, who } = page;
  return (
    <div className="space-y-6">
      <ActionForm action={createDiscussionAction} submit="Post question" resetOnSuccess className="rounded-md border p-3">
        <input type="hidden" name="requirementId" value={req.id} />
        <Field label="Ask a question or raise a concern" htmlFor="q-body">
          <textarea id="q-body" name="body" required maxLength={5000} className={textareaCls} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Assign to (optional)" htmlFor="q-assignee">
            <select id="q-assignee" name="assigneeId" className={inputCls} defaultValue="">
              <option value="">Nobody</option>
              {members.filter((m) => m.id !== actorId).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.roles.join(", ")})</option>)}
            </select>
          </Field>
          {current && (
            <Field label="About version" htmlFor="q-version">
              <select id="q-version" name="version" className={inputCls} defaultValue={current.version}>
                {page.versions.map((v) => <option key={v.id} value={v.version}>v{v.version}</option>)}
              </select>
            </Field>
          )}
        </div>
      </ActionForm>

      {page.discussions.length === 0 ? <Empty>No discussion yet.</Empty> : (
        <ul className="space-y-4">
          {page.discussions.map((d) => {
            const canResolve = actorId === d.authorId || actorId === d.assigneeId || page.canDecide;
            return (
              <li key={d.id} id={`d-${d.id}`} className="scroll-mt-4 rounded-md border">
                <div className="space-y-1 px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <StatusPill status={d.status} />
                    {d.version && <Pill>v{d.version}</Pill>}
                    <span className="font-medium text-foreground">{who.get(d.authorId)?.name}</span>
                    {d.assigneeId && <span>→ {who.get(d.assigneeId)?.name}</span>}
                    <span>· {formatDateTime(d.createdAt)}</span>
                  </div>
                  <Prose text={d.body} />
                </div>
                {d.replies.length > 0 && (
                  <ul className="space-y-2 border-t bg-muted/30 px-3 py-2">
                    {d.replies.map((r) => (
                      <li key={r.id}>
                        <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">{who.get(r.authorId)?.name}</span> · {formatDateTime(r.createdAt)}</p>
                        <Prose text={r.body} />
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap items-end gap-2 border-t px-3 py-2">
                  <ActionForm action={replyAction} submit="Reply" variant="outline" size="xs" resetOnSuccess hideSuccess className="min-w-60 flex-1">
                    <input type="hidden" name="discussionId" value={d.id} />
                    <label className="sr-only" htmlFor={`reply-${d.id}`}>Reply</label>
                    <textarea id={`reply-${d.id}`} name="body" required maxLength={5000} placeholder="Reply…" className={`${textareaCls} min-h-10`} />
                  </ActionForm>
                  {canResolve && (
                    <ActionForm action={setResolvedAction} submit={d.status === "open" ? "Mark resolved" : "Reopen"} variant="ghost" size="xs" hideSuccess>
                      <input type="hidden" name="discussionId" value={d.id} />
                      <input type="hidden" name="resolved" value={String(d.status === "open")} />
                    </ActionForm>
                  )}
                  {canDecideRecord && d.status === "open" && (
                    <Link href={`/decisions?project=${page.proj.id}&requirement=${req.id}&discussion=${d.id}#new`} className={buttonVariants({ variant: "ghost", size: "xs" })}>
                      Record as decision
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
