import { expect, it } from "vitest";
import { latestDay } from "./format";

it("accepts today's date anywhere in the world, and nothing later", () => {
  expect(latestDay(new Date("2026-12-26T09:00:00Z"))).toBe("2026-12-26");
  expect(latestDay(new Date("2026-12-26T11:00:00Z"))).toBe("2026-12-27"); // already the 27th at UTC+14
});
