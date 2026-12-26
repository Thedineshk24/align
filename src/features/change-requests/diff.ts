import type { Criterion, DesignRef } from "@/db/schema";

export type Snapshot = {
  title: string;
  businessRule: string;
  notes: string;
  acceptanceCriteria: Criterion[];
  designRefs: DesignRef[];
};

export type WordOp = { op: "eq" | "add" | "del"; text: string };
export type TextDiff = { changed: boolean; before: string; after: string; words: WordOp[] };
export type ItemDiff<T> = {
  kind: "added" | "removed" | "modified" | "unchanged";
  before?: T;
  after?: T;
  /** For modified items: which fields changed. */
  fields?: string[];
  words?: WordOp[];
};
export type SnapshotDiff = {
  title: TextDiff;
  businessRule: TextDiff;
  notes: TextDiff;
  criteria: ItemDiff<Criterion>[];
  designRefs: ItemDiff<DesignRef>[];
  /** Criteria kept from before are now in a different order. */
  reordered: boolean;
  changed: boolean;
  summary: { added: number; removed: number; modified: number };
};

// ponytail: O(n*m) LCS over word tokens. Unchanged text at both ends is skipped first and very
// long texts are matched by sentence before by word, so only long texts rewritten throughout
// reach the cap; those fall back to "replaced".
const LCS_CELL_CAP = 4_000_000;

/** Words, spaces, and the punctuation around words, so "list" still matches "list,". */
function tokenize(text: string): string[] {
  return (text.match(/\s+|\S+/g) ?? []).flatMap((t) => {
    const m = /^([([{"'“‘]*)(.*?)([)\]}"'”’.,;:!?]*)$/.exec(t);
    return m ? m.slice(1).filter(Boolean) : [t];
  });
}

const isWord = (token: string) => /[\p{L}\p{N}]/u.test(token);
const wordCount = (tokens: string[]) => tokens.filter(isWord).length;
/** Matching words matters more than matching punctuation, and spaces matter least. */
const weight = (token: string) => (isWord(token) ? 4 : token.trim() ? 2 : 1);

type Run = { eq: string } | { del: string; add: string };

/** The smallest word-level edit, as alternating unchanged and changed runs. */
function rawRuns(x: string[], y: string[]): Run[] {
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let end = 0;
  while (end < x.length - start && end < y.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  const a = x.slice(start, x.length - end);
  const b = y.slice(start, y.length - end);

  const out: Run[] = [];
  const same = (text: string) => {
    const last = out[out.length - 1];
    if (last && "eq" in last) last.eq += text;
    else if (text) out.push({ eq: text });
  };
  const change = (del: string, add: string) => {
    const last = out[out.length - 1];
    if (last && "del" in last) {
      last.del += del;
      last.add += add;
    } else if (del || add) out.push({ del, add });
  };

  same(x.slice(0, start).join(""));
  if (a.length * b.length > LCS_CELL_CAP) change(a.join(""), b.join(""));
  else {
    // dp[i][j] = weight of the best match between a[i..] and b[j..]
    const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--)
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + weight(a[i]) : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        same(a[i++]);
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) change(a[i++], "");
      else change("", b[j++]);
    }
    change(a.slice(i).join(""), b.slice(j).join(""));
  }
  same(x.slice(x.length - end).join(""));
  return out;
}

const replaces = (c: { del: string; add: string }) => Boolean(c.del.trim() && c.add.trim());

/** Joins changes that sit side by side, so readers compare phrases instead of word fragments. */
function joinPhrases(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const between = out[out.length - 1];
    const prev = out[out.length - 2];
    if ("del" in run && between && "eq" in between && prev && "del" in prev && !between.eq.includes("\n")) {
      const gap = wordCount(tokenize(between.eq));
      if (!between.eq.trim() || (gap <= 2 && (replaces(prev) || replaces(run)))) {
        prev.del += between.eq + run.del;
        prev.add += between.eq + run.add;
        out.pop();
        continue;
      }
    }
    out.push(run);
  }
  return out;
}

const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+/g) ?? [];
const sentences = (text: string) => text.match(/[\s\S]*?[.!?]\s+|[\s\S]+$/g) ?? [];

/**
 * Word-level changes grouped into phrases. Joining all but "add" gives `a`; all but "del" gives `b`.
 * Lines that did not change are set aside first, so rewriting one never marks another.
 */
export function wordDiff(a: string, b: string): WordOp[] {
  const out: WordOp[] = [];
  const push = (w: WordOp) => {
    const last = out[out.length - 1];
    if (last?.op === w.op) last.text += w.text;
    else if (w.text) out.push(w);
  };
  const within = (x: string[], y: string[], finer: (del: string, add: string) => void) => {
    for (const run of rawRuns(x, y)) {
      if ("eq" in run) push({ op: "eq", text: run.eq });
      else finer(run.del, run.add);
    }
  };
  const byWord = (del: string, add: string) => phraseDiff(del, add).forEach(push);
  within(lines(a), lines(b), (del, add) => {
    if (tokenize(del).length * tokenize(add).length > LCS_CELL_CAP) within(sentences(del), sentences(add), byWord);
    else byWord(del, add);
  });
  return out;
}

function phraseDiff(a: string, b: string): WordOp[] {
  const x = tokenize(a);
  const y = tokenize(b);
  const raw = rawRuns(x, y);

  // When little is shared, the old and new text read better whole than interleaved.
  const shared = wordCount(tokenize(raw.map((r) => ("eq" in r ? `${r.eq} ` : "")).join("")));
  const shorter = Math.min(wordCount(x), wordCount(y));
  if (shorter > 0 && shared / shorter < 0.4)
    return [
      { op: "del", text: a },
      { op: "add", text: b },
    ];

  const out: WordOp[] = [];
  const push = (op: WordOp["op"], text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last?.op === op) last.text += text;
    else out.push({ op, text });
  };
  for (const run of joinPhrases(raw)) {
    if ("eq" in run) {
      push("eq", run.eq);
      continue;
    }
    let { del, add } = run;
    // Spaces common to both sides are not part of the change.
    const lead = /^\s*/.exec(del)![0];
    const before = lead && add.startsWith(lead) ? lead : "";
    del = del.slice(before.length);
    add = add.slice(before.length);
    const trail = /\s*$/.exec(del)![0];
    const after = trail && add.endsWith(trail) ? trail : "";
    del = del.slice(0, del.length - after.length);
    add = add.slice(0, add.length - after.length);
    push("eq", before);
    // "zero." to "zero; or" reads as a phrase only with its word: take it along.
    const last = out[out.length - 1];
    if (del && add && last?.op === "eq" && (/^[^\s\p{L}\p{N}]/u.test(del) || /^[^\s\p{L}\p{N}]/u.test(add))) {
      const glued = /\S*$/.exec(last.text)![0];
      last.text = last.text.slice(0, last.text.length - glued.length);
      if (!last.text) out.pop();
      del = glued + del;
      add = glued + add;
    }
    push("del", del);
    push("add", add);
    push("eq", after);
  }
  return out;
}

/** A change made only of spaces or line breaks would be invisible: mark each one. */
export function showBlank(text: string): string {
  return text.trim() ? text : text.replace(/\n/g, "↵\n").replace(/[^\S\n]/g, "␣");
}

function textDiff(before: string, after: string): TextDiff {
  return { changed: before !== after, before, after, words: before === after ? [] : wordDiff(before, after) };
}

const DESIGN_FIELDS = ["url", "label", "figmaVersion", "screenshotUrl", "note"] as const;

function itemsDiff<T extends { id: string }>(
  before: T[],
  after: T[],
  changedFields: (a: T, b: T) => string[],
  words?: (a: T, b: T) => WordOp[],
): ItemDiff<T>[] {
  const afterById = new Map(after.map((x) => [x.id, x]));
  const beforeIds = new Set(before.map((x) => x.id));
  const out: ItemDiff<T>[] = [];
  for (const b of before) {
    const a = afterById.get(b.id);
    if (!a) {
      out.push({ kind: "removed", before: b });
      continue;
    }
    const fields = changedFields(b, a);
    out.push(
      fields.length
        ? { kind: "modified", before: b, after: a, fields, words: words?.(b, a) }
        : { kind: "unchanged", before: b, after: a },
    );
  }
  // Added items keep their position relative to the new list.
  for (const a of after) if (!beforeIds.has(a.id)) out.push({ kind: "added", after: a });
  return out;
}

/** Whether the items present in both lists changed places. Adding or removing one is not a move. */
function isReordered(before: { id: string }[], after: { id: string }[]): boolean {
  const beforeIds = before.map((x) => x.id);
  const afterIds = after.map((x) => x.id);
  const kept = beforeIds.filter((id) => afterIds.includes(id));
  return kept.join() !== afterIds.filter((id) => beforeIds.includes(id)).join();
}

export function diffSnapshots(before: Snapshot | null, after: Snapshot): SnapshotDiff {
  const prev: Snapshot = before ?? { title: "", businessRule: "", notes: "", acceptanceCriteria: [], designRefs: [] };
  const title = textDiff(prev.title, after.title);
  const businessRule = textDiff(prev.businessRule, after.businessRule);
  const notes = textDiff(prev.notes, after.notes);
  const criteria = itemsDiff(
    prev.acceptanceCriteria,
    after.acceptanceCriteria,
    (a, b) => (a.text === b.text ? [] : ["text"]),
    (a, b) => wordDiff(a.text, b.text),
  );
  const reordered = isReordered(prev.acceptanceCriteria, after.acceptanceCriteria);
  if (reordered) {
    // Show the new order; what was removed goes last.
    const place = new Map(after.acceptanceCriteria.map((c, i) => [c.id, i]));
    const at = (c: ItemDiff<Criterion>) => (c.after ? place.get(c.after.id)! : Infinity);
    criteria.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
  }
  const designRefs = itemsDiff(prev.designRefs, after.designRefs, (a, b) =>
    DESIGN_FIELDS.filter((f) => (a[f] ?? "") !== (b[f] ?? "")),
  );

  const items = [...criteria, ...designRefs];
  // A baseline's text fields count as additions, not modifications.
  const textModified = before ? [title, businessRule, notes].filter((t) => t.changed).length : 0;
  const summary = {
    added: items.filter((x) => x.kind === "added").length,
    removed: items.filter((x) => x.kind === "removed").length,
    modified: items.filter((x) => x.kind === "modified").length + textModified,
  };
  const changed = title.changed || businessRule.changed || notes.changed || items.some((x) => x.kind !== "unchanged");
  return { title, businessRule, notes, criteria, designRefs, reordered, changed, summary };
}

export type ChangedPart = {
  label: string;
  kind: ItemDiff<unknown>["kind"];
  /** Whole text, for parts that are new, removed or part of a baseline. */
  text?: string;
  /** Word-level changes, for modified text. */
  words?: WordOp[];
  design?: ItemDiff<DesignRef>;
};

const CONTEXT = 60;

/** Shortens long unchanged stretches around the changed words. Changed words are never cut. */
function shortenUnchanged(words: WordOp[]): WordOp[] {
  return words.map((w, i) => {
    // Cutting only a few words would cost more clarity than it saves space.
    if (w.op !== "eq" || w.text.length < CONTEXT * 3) return w;
    const head = i > 0 ? w.text.slice(0, CONTEXT).replace(/\S*$/, "") : "";
    const tail = i < words.length - 1 ? w.text.slice(-CONTEXT).replace(/^\S*/, "") : "";
    const short = `${head.trimEnd()} … ${tail.trimStart()}`;
    return { op: "eq", text: i === 0 ? short.trimStart() : i === words.length - 1 ? short.trimEnd() : short };
  });
}

/** Only the parts that differ, in reading order, for places too small for the full comparison. */
export function changedParts(diff: SnapshotDiff, baseline = false): ChangedPart[] {
  const text = (label: string, d: TextDiff): ChangedPart[] => {
    if (baseline) return d.after ? [{ label, kind: "unchanged", text: d.after }] : [];
    if (!d.changed) return [];
    if (!d.before) return [{ label, kind: "added", text: d.after }];
    if (!d.after) return [{ label, kind: "removed", text: d.before }];
    return [{ label, kind: "modified", words: shortenUnchanged(d.words) }];
  };
  const listed = <T,>(items: ItemDiff<T>[]) =>
    baseline ? items.map((x) => ({ ...x, kind: "unchanged" as const })) : items.filter((x) => x.kind !== "unchanged");
  return [
    ...(baseline ? [] : text("Title", diff.title)),
    ...text("Business rule", diff.businessRule),
    ...listed(diff.criteria).map((c) => ({
      label: "Acceptance criterion",
      kind: c.kind,
      ...(c.kind === "modified" && c.words ? { words: shortenUnchanged(c.words) } : { text: (c.after ?? c.before)?.text }),
    })),
    ...(diff.reordered && !baseline ? [{ label: "Acceptance criteria", kind: "modified" as const, text: "Order changed" }] : []),
    ...listed(diff.designRefs).map((design) => ({ label: "Design reference", kind: design.kind, design })),
    ...text("Notes", diff.notes),
  ];
}
