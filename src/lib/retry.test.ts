import { describe, expect, it } from "vitest";
import { tooManyAttempts } from "./retry";

describe("tooManyAttempts", () => {
  it("says how long to wait", () => {
    expect(tooManyAttempts("300")).toBe("Too many attempts. Try again in 5 minutes.");
    expect(tooManyAttempts("61")).toBe("Too many attempts. Try again in 2 minutes.");
    expect(tooManyAttempts("60")).toBe("Too many attempts. Try again in 1 minute.");
    expect(tooManyAttempts("8")).toBe("Too many attempts. Try again in 1 minute.");
  });

  it("does not invent a time when the server gives none", () => {
    for (const v of [null, "", "soon", "-5", "0"]) expect(tooManyAttempts(v)).toBe("Too many attempts. Try again in a few minutes.");
  });
});
