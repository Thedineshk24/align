import { describe, expect, it } from "vitest";
import { refNumber } from "./refs";

describe("refNumber", () => {
  it("reads a requirement or change number", () => {
    expect(refNumber("REQ-12")).toBe(12);
    expect(refNumber(" req-12 ")).toBe(12);
    expect(refNumber("12")).toBe(12);
  });
  it("answers null for anything that cannot be a number in the database", () => {
    for (const bad of ["", " ", "REQ-", "0", "REQ-0", "1.5", "-3", "1e3", "abc", "REQ-12x", "2147483648", "99999999999999999999", "%E0%A4%A"]) expect(refNumber(bad), bad).toBeNull();
    expect(refNumber("2147483647")).toBe(2147483647);
  });
});
