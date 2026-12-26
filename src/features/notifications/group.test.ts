import { describe, expect, it } from "vitest";
import { groupNotes, type Note } from "./group";

let n = 0;
/** Newest first, like the inbox query returns them. */
const note = (href: string, title: string, read = false): Note => ({
  id: `n${++n}`,
  userId: "u1",
  kind: "change_accepted",
  title,
  href,
  createdAt: new Date(2026, 0, 1, 0, 0, 1000 - n),
  readAt: read ? new Date() : null,
});

describe("groupNotes", () => {
  it("lists a change once, with its newest update first and the older ones kept", () => {
    const groups = groupNotes([
      note("/changes/5", "Accepted"),
      note("/changes/6", "Other change"),
      note("/changes/5", "Impact recorded", true),
      note("/changes/5", "Proposed", true),
    ]);
    expect(groups.map((g) => [g.changeNumber, g.latest.title, g.earlier.map((e) => e.title)])).toEqual([
      [5, "Accepted", ["Impact recorded", "Proposed"]],
      [6, "Other change", []],
    ]);
  });

  it("stays unread while any update about the change is unread", () => {
    const [g] = groupNotes([note("/changes/5", "Accepted", true), note("/changes/5", "Proposed")]);
    expect(g.unread).toBe(true);
    expect(groupNotes([note("/changes/5", "Accepted", true)])[0].unread).toBe(false);
  });

  it("never merges questions or replies, even on the same requirement", () => {
    const href = "/requirements/REQ-1?tab=discussion";
    const groups = groupNotes([note(href, "New reply on REQ-1"), note(href, "Question for you on REQ-1")]);
    expect(groups).toHaveLength(2);
    expect(groups.every((g) => g.changeNumber === null)).toBe(true);
  });
});
