import type { notification } from "@/db/schema";

export type Note = typeof notification.$inferSelect;
export type NoteGroup = {
  /** Set when the notification is about a change request; null for questions and replies. */
  changeNumber: number | null;
  latest: Note;
  /** Older updates about the same change, newest first. */
  earlier: Note[];
  unread: boolean;
};

/** Notifications (newest first) with every change listed once. Anything else stays separate. */
export function groupNotes(notes: Note[]): NoteGroup[] {
  const byChange = new Map<number, NoteGroup>();
  const out: NoteGroup[] = [];
  for (const n of notes) {
    const m = /^\/changes\/(\d+)$/.exec(n.href);
    const changeNumber = m ? Number(m[1]) : null;
    const known = changeNumber === null ? undefined : byChange.get(changeNumber);
    if (known) {
      known.earlier.push(n);
      known.unread ||= !n.readAt;
      continue;
    }
    const g: NoteGroup = { changeNumber, latest: n, earlier: [], unread: !n.readAt };
    if (changeNumber !== null) byChange.set(changeNumber, g);
    out.push(g);
  }
  return out;
}
