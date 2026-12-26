import { describe, expect, it } from "vitest";
import { AppError } from "@/features/access";
import { expectedMessage } from "./action-error";

describe("expectedMessage", () => {
  it("passes on what the app itself refused", () => {
    expect(expectedMessage(new AppError("invalid", "Name is required."))).toBe("Name is required.");
  });
  it("explains stale or malformed ids and numbers the database refused", () => {
    for (const code of ["22P02", "22003", "23503"]) expect(expectedMessage({ cause: { code } })).toMatch(/Nothing was saved\. Reload the page/);
  });
  it("leaves real faults to be logged", () => {
    expect(expectedMessage(new Error("boom"))).toBeNull();
    expect(expectedMessage({ code: "57P01" })).toBeNull();
  });
});
