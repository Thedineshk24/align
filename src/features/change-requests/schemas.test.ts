import { describe, expect, it } from "vitest";
import { proposalPatchSchema } from "./schemas";

const ref = (url: string) => ({ designRefs: [{ id: "3f0c1c1e-6d0a-4b57-9c39-0d6b0f1c2a11", url, label: "Pricing form", figmaVersion: "v1" }] });

describe("design references in a proposal", () => {
  it.each(["https://www.figma.com/design/AbC", "https://claude.ai/public/artifacts/abc", "https://pricing-demo.vercel.app/"])("saves %s", (url) => {
    expect(proposalPatchSchema.safeParse(ref(url)).success).toBe(true);
  });

  it.each(["http://claude.ai/x", "javascript:alert(1)", "https://figma.com@evil.example/x", ""])("refuses %s with a clear message", (url) => {
    const r = proposalPatchSchema.safeParse(ref(url));
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe("Design links must start with https:// and cannot contain a user name or hidden characters.");
  });

  it("holds screenshot links to the same rule", () => {
    const shot = (screenshotUrl: string) => proposalPatchSchema.safeParse({ designRefs: [{ ...ref("https://figma.com/x").designRefs[0], screenshotUrl }] }).success;
    expect(shot("https://img.example.com/a.png")).toBe(true);
    expect(shot("")).toBe(true);
    expect(shot("https://figma.com@evil.example/new.png")).toBe(false);
    expect(shot("data:image/png;base64,AAAA")).toBe(false);
  });
});
