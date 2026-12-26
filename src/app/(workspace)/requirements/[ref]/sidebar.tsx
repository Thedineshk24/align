import { ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { ActionForm } from "@/components/shared/action-form";
import { DesignRefLine } from "@/components/shared/diff-view";
import { inputCls, Section } from "@/components/shared/ui-bits";
import { buttonVariants } from "@/components/ui/button";
import { type Actor, hasRole } from "@/features/access";
import { proposeChangeAction } from "@/features/change-requests/actions";
import {
  addDependencyAction,
  addStakeholderAction,
  addWorkItemAction,
  removeDependencyAction,
  removeStakeholderAction,
  removeWorkItemAction,
  setStatusAction,
  startDevelopmentAction,
} from "@/features/requirements/actions";
import type { RequirementPage } from "@/features/requirements/queries";
import { reqRef } from "@/lib/format";

function RemoveButton({ label }: { label: string }) {
  return (
    <button type="submit" aria-label={label} title={label} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
      <X className="size-3.5" aria-hidden />
    </button>
  );
}

export function RequirementSidebar({ page, actor }: { page: RequirementPage; actor: Actor }) {
  const { req, current, open, stakeholders, members, workItems, deps, dependents, who } = page;
  const notStakeholders = members.filter((m) => !stakeholders.some((s) => s.id === m.id));
  const canStartDev = req.status === "agreed" && (page.canDecide || hasRole(actor, "frontend", "backend"));

  return (
    <aside className="space-y-6 text-sm">
      <Section title="Owner">
        <p>{who.get(req.ownerId)?.name}</p>
        {canStartDev && (
          <ActionForm action={startDevelopmentAction} submit="Mark development started" variant="outline" size="xs">
            <input type="hidden" name="requirementId" value={req.id} />
          </ActionForm>
        )}
        {page.canDecide && req.status === "in_development" && (
          <ActionForm action={setStatusAction} submit="Mark done" variant="ghost" size="xs" hideSuccess>
            <input type="hidden" name="requirementId" value={req.id} />
            <input type="hidden" name="status" value="done" />
          </ActionForm>
        )}
        {page.canDecide && req.status === "done" && (
          <ActionForm action={setStatusAction} submit="Reopen" variant="ghost" size="xs" hideSuccess>
            <input type="hidden" name="requirementId" value={req.id} />
            <input type="hidden" name="status" value="in_development" />
          </ActionForm>
        )}
        {req.devStartedAt && <p className="text-xs text-muted-foreground">Development started; changes now need impact review and acknowledgement.</p>}
      </Section>

      <Section title="Propose a change">
        {!current ? (
          <p className="text-xs text-muted-foreground">Available once the baseline is agreed.</p>
        ) : open ? (
          <p className="text-xs">
            <Link href={`/changes/${open.number}`} className="font-medium underline">CR-{open.number}</Link> is open. Add your changes there so nobody overwrites anybody.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <ActionForm action={proposeChangeAction} submit="Requirement change" variant="outline" size="xs">
              <input type="hidden" name="requirementId" value={req.id} />
              <input type="hidden" name="kind" value="requirement" />
            </ActionForm>
            <ActionForm action={proposeChangeAction} submit="Design change" variant="outline" size="xs">
              <input type="hidden" name="requirementId" value={req.id} />
              <input type="hidden" name="kind" value="design" />
            </ActionForm>
          </div>
        )}
      </Section>

      <Section title={`Stakeholders (${stakeholders.length})`}>
        <ul className="space-y-1">
          {stakeholders.map((s) => (
            <li key={s.id} className="flex items-center gap-2">
              <span className="flex-1">{s.name} <span className="text-xs text-muted-foreground">{s.roles.join(", ")}</span></span>
              {s.id !== req.ownerId && (page.canDecide || s.id === actor.id) && (
                <ActionForm
                  action={removeStakeholderAction}
                  hideSuccess
                  confirm={`Remove ${s.name} from this requirement? They are no longer told about changes, and anything they still had to acknowledge here is dropped.`}
                >
                  <input type="hidden" name="requirementId" value={req.id} />
                  <input type="hidden" name="userId" value={s.id} />
                  <RemoveButton label={`Remove ${s.name}`} />
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
        {notStakeholders.length > 0 && (
          <ActionForm action={addStakeholderAction} submit="Add" variant="outline" size="xs" hideSuccess className="flex-row items-center">
            <input type="hidden" name="requirementId" value={req.id} />
            <label className="sr-only" htmlFor="add-stakeholder">Add stakeholder</label>
            <select id="add-stakeholder" name="userId" className={`${inputCls} h-7 text-xs`}>
              {notStakeholders.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </ActionForm>
        )}
      </Section>

      <Section title="Design references">
        {current?.designRefs.length ? (
          <ul className="space-y-1.5">{current.designRefs.map((r) => <li key={r.id}><DesignRefLine r={r} /></li>)}</ul>
        ) : (
          <p className="text-xs text-muted-foreground">None in the agreed version.{current ? " UX can add them with a design change." : " Add them to the baseline draft."}</p>
        )}
        <p className="text-xs text-muted-foreground">
          A live link may show a newer design than the agreed baseline. The baseline label records which version was agreed.
        </p>
      </Section>

      <Section title={`ADO work items (${workItems.length})`}>
        <ul className="space-y-1">
          {workItems.map((w) => (
            <li key={w.id} className="flex items-center gap-2">
              <a href={w.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-xs hover:underline">
                #{w.adoId}<ExternalLink className="size-3" aria-hidden /><span className="sr-only">(opens Azure DevOps)</span>
              </a>
              <span className="min-w-0 flex-1 truncate">{w.title || <span className="text-muted-foreground">{w.relation}</span>}</span>
              <ActionForm action={removeWorkItemAction} hideSuccess confirm={`Unlink work item ${w.adoId} from this requirement?`}>
                <input type="hidden" name="workItemId" value={w.id} />
                <RemoveButton label={`Unlink work item ${w.adoId}`} />
              </ActionForm>
            </li>
          ))}
        </ul>
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Link a work item</summary>
          <ActionForm action={addWorkItemAction} submit="Link" variant="outline" size="xs" resetOnSuccess className="mt-2">
            <input type="hidden" name="requirementId" value={req.id} />
            <label className="text-xs" htmlFor="wi-url">Work item URL</label>
            <input id="wi-url" name="url" required type="url" placeholder="https://dev.azure.com/org/project/_workitems/edit/123" className={`${inputCls} h-7 text-xs`} />
            <label className="text-xs" htmlFor="wi-title">Title (optional)</label>
            <input id="wi-title" name="title" maxLength={200} className={`${inputCls} h-7 text-xs`} />
            <div className="flex gap-2">
              <select name="type" aria-label="Work item type" className={`${inputCls} h-7 text-xs`} defaultValue="">
                <option value="">Type…</option><option>User Story</option><option>Task</option><option>Bug</option><option>Feature</option>
              </select>
              <select name="relation" aria-label="Relationship" className={`${inputCls} h-7 text-xs`} defaultValue="implements">
                <option value="implements">implements</option><option value="tests">tests</option><option value="related">related</option>
              </select>
            </div>
          </ActionForm>
        </details>
      </Section>

      <Section title="Dependencies">
        {deps.length === 0 && dependents.length === 0 && <p className="text-xs text-muted-foreground">None.</p>}
        <ul className="space-y-1">
          {deps.map((d) => (
            <li key={d.id} className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">depends on</span>
              <Link href={`/requirements/${reqRef(d.number)}`} className="min-w-0 flex-1 truncate hover:underline">{reqRef(d.number)} {d.title}</Link>
              <ActionForm action={removeDependencyAction} hideSuccess>
                <input type="hidden" name="requirementId" value={req.id} />
                <input type="hidden" name="dependsOnId" value={d.id} />
                <RemoveButton label={`Remove dependency on ${reqRef(d.number)}`} />
              </ActionForm>
            </li>
          ))}
          {dependents.map((d) => (
            <li key={d.id} className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">needed by</span>
              <Link href={`/requirements/${reqRef(d.number)}`} className="truncate hover:underline">{reqRef(d.number)} {d.title}</Link>
            </li>
          ))}
        </ul>
        <ActionForm action={addDependencyAction} submit="Add" variant="outline" size="xs" resetOnSuccess className="flex-row items-center">
          <input type="hidden" name="requirementId" value={req.id} />
          <label className="sr-only" htmlFor="dep">Depends on requirement</label>
          <input id="dep" name="dependsOn" required placeholder="REQ-12" className={`${inputCls} h-7 text-xs`} />
        </ActionForm>
      </Section>

      {page.isAdmin && (
        <Link href="/settings/members" className={buttonVariants({ variant: "ghost", size: "xs" })}>Manage project members</Link>
      )}
    </aside>
  );
}
