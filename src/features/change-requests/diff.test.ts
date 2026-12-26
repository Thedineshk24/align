import { describe, expect, it } from "vitest";
import { changedParts, diffSnapshots, showBlank, type Snapshot, wordDiff } from "./diff";

const base: Snapshot = {
  title: "Workshop price validation",
  businessRule: "Workshop ticket price must be greater than zero.",
  notes: "",
  acceptanceCriteria: [
    { id: "c1", text: "Paid workshops can be created." },
    { id: "c2", text: "Zero price is rejected." },
  ],
  designRefs: [{ id: "d1", url: "https://www.figma.com/design/abc/Pricing", label: "Pricing form", figmaVersion: "v1" }],
};

describe("wordDiff", () => {
  /** Reads like the screen: [-old-] and {+new+}. */
  const show = (a: string, b: string) =>
    wordDiff(a, b).map((w) => (w.op === "eq" ? w.text : w.op === "del" ? `[-${w.text}-]` : `{+${w.text}+}`)).join("");

  it("marks a single replaced word", () => {
    expect(show("Prices must be checked against the list", "Prices must be validated against the list")).toBe(
      "Prices must be [-checked-]{+validated+} against the list",
    );
  });

  it("shows neighbouring changes as one old phrase and one new phrase", () => {
    expect(show("The price must be positive for every workshop", "The price may be zero for every workshop")).toBe(
      "The price [-must be positive-]{+may be zero+} for every workshop",
    );
  });

  it("does not repeat a word just because its punctuation changed", () => {
    expect(show("checked against the venue price list before booking.", "checked against the venue price list, and stored before booking.")).toBe(
      "checked against the venue price list{+, and stored+} before booking.",
    );
    expect(show("Prices are checked before a booking is confirmed.", "Prices are checked before a booking is confirmed, and the result is stored.")).toBe(
      "Prices are checked before a booking is confirmed{+, and the result is stored+}.",
    );
  });

  it("keeps changes that are far apart separate", () => {
    expect(show("Prices must be checked against the venue list before booking", "Prices must be validated against the venue list after booking")).toBe(
      "Prices must be [-checked-]{+validated+} against the venue list [-before-]{+after+} booking",
    );
  });

  it("shows the whole old and new text when little is shared", () => {
    expect(show("Synthetic example.", "Applies to paid workshops only.")).toBe("[-Synthetic example.-]{+Applies to paid workshops only.+}");
  });

  it("does not strike out kept text when a lot is added after it", () => {
    expect(show("Price is required.", "Price is required. It is checked against the venue list and stored with the booking for audits.")).toBe(
      "Price is required.{+ It is checked against the venue list and stored with the booking for audits.+}",
    );
  });

  it("does not join changes on different lines", () => {
    expect(show("First rule stays old\nSecond rule stays old", "First rule stays new\nSecond rule stays new")).toBe(
      "First rule stays [-old-]{+new+}\nSecond rule stays [-old-]{+new+}",
    );
  });

  it("still finds a one-word change in the longest text the form allows", () => {
    const filler = "every workshop price is checked against the venue list ".repeat(85);
    const words = wordDiff(`${filler}old ${filler}`, `${filler}new ${filler}`);
    expect(words.filter((w) => w.op !== "eq")).toEqual([{ op: "del", text: "old" }, { op: "add", text: "new" }]);
  });

  it("never loses or invents text, whatever the edit", () => {
    let seed = 7;
    const pick = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    const bits = ["price", "list,", "(paid)", "1.5", " ", "\n", "is", "zero.", "—", "the", "re-check", "the", '"free"', "  "];
    const text = () => Array.from({ length: pick(14) }, () => bits[pick(bits.length)] + (pick(3) ? " " : "")).join("");
    for (let i = 0; i < 3000; i++) {
      const [a, b] = [text(), text()];
      const words = wordDiff(a, b);
      expect(words.filter((w) => w.op !== "add").map((w) => w.text).join("")).toBe(a);
      expect(words.filter((w) => w.op !== "del").map((w) => w.text).join("")).toBe(b);
      expect(words.every((w) => w.text)).toBe(true);
    }
  });

  it("keeps an unchanged line unmarked when another line is rewritten", () => {
    const kept = "Refunds are paid within 14 days.\n";
    const before = "Tickets for workshops must be priced above zero and checked by the venue before they go on sale.";
    const after = "Organisers choose any amount, including free, provided finance has signed off that decision in writing.";
    expect(wordDiff(kept + before, kept + after)).toEqual([
      { op: "eq", text: kept },
      { op: "del", text: before },
      { op: "add", text: after },
    ]);
  });

  it("finds small edits at both ends of the longest rule and the longest notes", () => {
    for (const max of [5000, 10000]) {
      let middle = "";
      for (let i = 0; middle.length < max - 120; i++) middle += `Sentence ${i} explains how a booking is handled. `;
      const text = (first: string, days: number) => `${first} bookings are ignored. ${middle}Refunds are paid within ${days} days.`;
      const changes = wordDiff(text("Draft", 14), text("Unpaid", 30)).filter((w) => w.op !== "eq");
      expect(changes.map((w) => w.text)).toEqual(["Draft", "Unpaid", "14", "30"]);
    }
  });

  it("makes changed blank space visible, and leaves other text alone", () => {
    expect(showBlank("\n")).toBe("↵\n");
    expect(showBlank("\n\n")).toBe("↵\n↵\n");
    expect(showBlank("  ")).toBe("␣␣");
    expect(showBlank("two words")).toBe("two words");
  });

  it("returns a single equal segment for identical text", () => {
    expect(wordDiff("same text", "same text")).toEqual([{ op: "eq", text: "same text" }]);
  });
});

describe("diffSnapshots", () => {
  it("reports no change for identical snapshots", () => {
    const d = diffSnapshots(base, structuredClone(base));
    expect(d.changed).toBe(false);
    expect(d.summary).toEqual({ added: 0, removed: 0, modified: 0 });
  });

  it("distinguishes modified criteria (same id) from added and removed ones", () => {
    const next: Snapshot = {
      ...base,
      acceptanceCriteria: [
        { id: "c1", text: "Paid workshops can be created." },
        { id: "c2", text: "Zero price is accepted for independent workshops." },
        { id: "c3", text: "Dependent workshops with paid primary tickets cannot be free." },
      ],
    };
    const d = diffSnapshots(base, next);
    expect(d.criteria.map((c) => c.kind)).toEqual(["unchanged", "modified", "added"]);
    expect(d.summary).toEqual({ added: 1, removed: 0, modified: 1 });

    const removed = diffSnapshots(next, base);
    expect(removed.criteria.find((c) => c.kind === "removed")?.before?.id).toBe("c3");
  });

  it("detects a changed Figma version on the same design reference", () => {
    const next: Snapshot = { ...base, designRefs: [{ ...base.designRefs[0], figmaVersion: "v2" }] };
    const d = diffSnapshots(base, next);
    expect(d.designRefs[0].kind).toBe("modified");
    expect(d.designRefs[0].fields).toEqual(["figmaVersion"]);
    expect(d.changed).toBe(true);
  });

  it("treats every item as added when there is no previous version (baseline)", () => {
    const d = diffSnapshots(null, base);
    expect(d.title.changed).toBe(true);
    expect(d.criteria.every((c) => c.kind === "added")).toBe(true);
    expect(d.summary.added).toBe(3); // 2 criteria + 1 design ref
  });

  it("flags business rule text changes with a word diff", () => {
    const d = diffSnapshots(base, { ...base, businessRule: "Independent workshops may have a zero price." });
    expect(d.businessRule.changed).toBe(true);
    expect(d.businessRule.words.some((w) => w.op === "add")).toBe(true);
    expect(d.summary.modified).toBe(1);
  });
});

describe("reordered criteria", () => {
  const [c1, c2] = base.acceptanceCriteria;
  const c3 = { id: "c3", text: "The price is shown." };

  it("lists them in the new order and says so", () => {
    const d = diffSnapshots(base, { ...base, title: "New title", acceptanceCriteria: [c2, c1] });
    expect(d.reordered).toBe(true);
    expect(d.criteria.map((c) => c.after?.id)).toEqual(["c2", "c1"]);
    expect(changedParts(d)).toContainEqual({ label: "Acceptance criteria", kind: "modified", text: "Order changed" });
  });

  it("does not call adding or removing one a reorder", () => {
    expect(diffSnapshots(base, { ...base, acceptanceCriteria: [c3, c1, c2] }).reordered).toBe(false);
    expect(diffSnapshots(base, { ...base, acceptanceCriteria: [c2] }).reordered).toBe(false);
  });
});

describe("changedParts", () => {
  it("lists only what changed, in reading order", () => {
    const next: Snapshot = {
      ...base,
      title: "Workshop pricing",
      notes: "Agreed with finance.",
      acceptanceCriteria: [base.acceptanceCriteria[0], { id: "c3", text: "Refunds follow the venue policy." }],
      designRefs: [{ ...base.designRefs[0], figmaVersion: "v2" }],
    };
    const parts = changedParts(diffSnapshots(base, next));
    expect(parts.map((p) => [p.label, p.kind])).toEqual([
      ["Title", "modified"],
      ["Acceptance criterion", "removed"],
      ["Acceptance criterion", "added"],
      ["Design reference", "modified"],
      ["Notes", "added"],
    ]);
    expect(parts[2].text).toBe("Refunds follow the venue policy.");
    expect(parts[3].design?.after?.figmaVersion).toBe("v2");
  });

  it("has nothing to list when nothing changed", () => {
    expect(changedParts(diffSnapshots(base, structuredClone(base)))).toEqual([]);
  });

  it("lists the agreed content of a baseline without calling it a change", () => {
    const parts = changedParts(diffSnapshots(null, base), true);
    expect(parts.map((p) => [p.label, p.kind])).toEqual([
      ["Business rule", "unchanged"],
      ["Acceptance criterion", "unchanged"],
      ["Acceptance criterion", "unchanged"],
      ["Design reference", "unchanged"],
    ]);
  });

  it("leaves short text whole", () => {
    const next = { ...base, businessRule: "Workshop ticket price must be greater than one." };
    const [rule] = changedParts(diffSnapshots(base, next));
    expect(rule.words).toEqual(wordDiff(base.businessRule, next.businessRule));
  });

  it("shortens long unchanged text but never the changed words", () => {
    const filler = "same words repeated here ".repeat(20);
    const before = { ...base, businessRule: `${filler}price is zero ${filler}` };
    const after = { ...base, businessRule: `${filler}price is positive ${filler}` };
    const [rule] = changedParts(diffSnapshots(before, after));
    const words = rule.words!;
    expect(words.filter((w) => w.op !== "eq").map((w) => w.text)).toEqual(["zero", "positive"]);
    const text = words.map((w) => w.text).join("");
    expect(text.length).toBeLessThan(200);
    expect(text.startsWith("… ")).toBe(true);
    expect(text.endsWith(" …")).toBe(true);
    expect(text).toContain("price is ");
  });
});
