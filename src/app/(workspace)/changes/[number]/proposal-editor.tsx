"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ActionForm } from "@/components/shared/action-form";
import { Field, inputCls, textareaCls } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import type { Criterion, DesignRef, Team } from "@/db/schema";
import { updateProposalAction } from "@/features/change-requests/actions";

const TEAMS: Team[] = ["product", "ux", "frontend", "backend", "qa"];

export type EditorValue = {
  title: string;
  businessRule: string;
  notes: string;
  acceptanceCriteria: Criterion[];
  designRefs: DesignRef[];
  reason: string;
  affectedTeams: Team[];
  track: "lightweight" | "standard";
  workItemIds: string[];
};

function move<T>(list: T[], i: number, d: -1 | 1) {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function ProposalEditor({
  changeRequestId,
  revision,
  initial,
  isBaseline,
  workItems,
}: {
  changeRequestId: string;
  revision: number;
  initial: EditorValue;
  isBaseline: boolean;
  workItems: { id: string; adoId: number; title: string }[];
}) {
  const [v, setV] = useState(initial);
  const set = <K extends keyof EditorValue>(k: K, val: EditorValue[K]) => setV((s) => ({ ...s, [k]: val }));
  const setCriterion = (i: number, text: string) => set("acceptanceCriteria", v.acceptanceCriteria.map((c, j) => (j === i ? { ...c, text } : c)));
  const setRef = (i: number, patch: Partial<DesignRef>) => set("designRefs", v.designRefs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const payload = isBaseline ? { ...v, reason: undefined } : v;

  return (
    <ActionForm action={updateProposalAction} submit={`Save (revision ${revision} → ${revision + 1})`}>
      <input type="hidden" name="changeRequestId" value={changeRequestId} />
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="payload" value={JSON.stringify(payload)} />

      {!isBaseline && (
        <Field label="Why is this change needed?" htmlFor="e-reason">
          <textarea id="e-reason" value={v.reason} onChange={(e) => set("reason", e.target.value)} maxLength={2000} className={`${textareaCls} min-h-14`} />
        </Field>
      )}
      <Field label="Title" htmlFor="e-title">
        <input id="e-title" value={v.title} onChange={(e) => set("title", e.target.value)} maxLength={200} className={inputCls} />
      </Field>
      <Field label="Business rule" htmlFor="e-rule">
        <textarea id="e-rule" value={v.businessRule} onChange={(e) => set("businessRule", e.target.value)} maxLength={5000} className={textareaCls} />
      </Field>

      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium">Acceptance criteria</legend>
        {v.acceptanceCriteria.map((c, i) => (
          <div key={c.id} className="flex items-start gap-1">
            <span className="mt-1.5 w-5 text-right font-mono text-xs text-muted-foreground">{i + 1}.</span>
            <label className="sr-only" htmlFor={`c-${c.id}`}>Criterion {i + 1}</label>
            <textarea id={`c-${c.id}`} value={c.text} onChange={(e) => setCriterion(i, e.target.value)} maxLength={1000} className={`${textareaCls} min-h-9 flex-1`} />
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move criterion ${i + 1} up`} onClick={() => set("acceptanceCriteria", move(v.acceptanceCriteria, i, -1))}><ArrowUp /></Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move criterion ${i + 1} down`} onClick={() => set("acceptanceCriteria", move(v.acceptanceCriteria, i, 1))}><ArrowDown /></Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove criterion ${i + 1}`} onClick={() => set("acceptanceCriteria", v.acceptanceCriteria.filter((_, j) => j !== i))}><Trash2 /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="xs" onClick={() => set("acceptanceCriteria", [...v.acceptanceCriteria, { id: crypto.randomUUID(), text: "" }])}>
          <Plus /> Add criterion
        </Button>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-xs font-medium">Design references</legend>
        {v.designRefs.map((r, i) => (
          <div key={r.id} className="grid gap-1.5 rounded-md border p-2 sm:grid-cols-2">
            <input aria-label="Label" placeholder="Label (e.g. Pricing form)" value={r.label} onChange={(e) => setRef(i, { label: e.target.value })} className={inputCls} />
            <input type="url" aria-label="Design link" placeholder="https://… (Figma, Claude, ChatGPT, prototype)" value={r.url} onChange={(e) => setRef(i, { url: e.target.value })} className={inputCls} />
            <input aria-label="Agreed version or name" placeholder="Agreed version or name (e.g. v3)" value={r.figmaVersion ?? ""} onChange={(e) => setRef(i, { figmaVersion: e.target.value })} className={inputCls} />
            <input aria-label="Screenshot URL (optional)" placeholder="Screenshot URL (optional, https)" value={r.screenshotUrl ?? ""} onChange={(e) => setRef(i, { screenshotUrl: e.target.value })} className={inputCls} />
            <input aria-label="What changed in the design" placeholder="What changed / note" value={r.note ?? ""} onChange={(e) => setRef(i, { note: e.target.value })} className={`${inputCls} sm:col-span-2`} />
            <Button type="button" variant="ghost" size="xs" className="justify-self-start" onClick={() => set("designRefs", v.designRefs.filter((_, j) => j !== i))}>
              <Trash2 /> Remove reference
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="xs" onClick={() => set("designRefs", [...v.designRefs, { id: crypto.randomUUID(), url: "", label: "", figmaVersion: "" }])}>
          <Plus /> Add design link
        </Button>
      </fieldset>

      <Field label="Supplementary notes" htmlFor="e-notes">
        <textarea id="e-notes" value={v.notes} onChange={(e) => set("notes", e.target.value)} maxLength={10000} className={textareaCls} />
      </Field>

      {!isBaseline && (
        <div className="grid gap-3 sm:grid-cols-2">
          <fieldset>
            <legend className="text-xs font-medium">Affected teams</legend>
            <div className="mt-1 flex flex-wrap gap-3">
              {TEAMS.map((t) => (
                <label key={t} className="flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={v.affectedTeams.includes(t)}
                    onChange={(e) => set("affectedTeams", e.target.checked ? [...v.affectedTeams, t] : v.affectedTeams.filter((x) => x !== t))}
                  />
                  {t}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Review track" htmlFor="e-track" hint="Lightweight: copy, minor layout, small corrections. Standard: business rules, APIs, data, several teams.">
            <select id="e-track" value={v.track} onChange={(e) => set("track", e.target.value as EditorValue["track"])} className={inputCls}>
              <option value="standard">Standard (impact review required after dev start)</option>
              <option value="lightweight">Lightweight (owner review only)</option>
            </select>
          </Field>
        </div>
      )}

      {!isBaseline && workItems.length > 0 && (
        <fieldset>
          <legend className="text-xs font-medium">Potentially affected ADO work items</legend>
          <div className="mt-1 flex flex-wrap gap-3">
            {workItems.map((w) => (
              <label key={w.id} className="flex items-center gap-1.5 text-sm wrap-anywhere">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={v.workItemIds.includes(w.id)}
                  onChange={(e) => set("workItemIds", e.target.checked ? [...v.workItemIds, w.id] : v.workItemIds.filter((x) => x !== w.id))}
                />
                #{w.adoId} {w.title}
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </ActionForm>
  );
}
