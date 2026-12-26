import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseInput } from "./validate";

const refusal = (schema: z.ZodType, input: unknown) => {
  try {
    parseInput(schema, input);
  } catch (e) {
    return (e as Error).message;
  }
  return null;
};

describe("parseInput", () => {
  it("returns the checked input", () => {
    expect(parseInput(z.object({ a: z.string().trim() }), { a: " x " })).toEqual({ a: "x" });
  });
  it("says what is wrong in plain words", () => {
    expect(refusal(z.object({ businessRule: z.string().max(5) }), { businessRule: "123456" })).toBe("Business rule can have at most 5 characters.");
    expect(refusal(z.string().max(5), "123456")).toBe("This text can have at most 5 characters.");
    expect(refusal(z.object({ requirementIds: z.array(z.string()).max(1) }), { requirementIds: ["a", "b"] })).toBe("Choose at most 1.");
    expect(refusal(z.object({ team: z.enum(["qa"]) }), { team: "x" })).toBe("Choose one of the listed options for team.");
    expect(refusal(z.object({ projectId: z.uuid() }), { projectId: "x" })).toBe("This form is out of date. Reload the page and try again.");
    expect(refusal(z.object({ hours: z.number() }), { hours: Number.NaN })).toBe("Hours must be a number.");
  });
  it("keeps a message written for the field", () => {
    expect(refusal(z.string().min(1, "Write something first."), "")).toBe("Write something first.");
  });
});
