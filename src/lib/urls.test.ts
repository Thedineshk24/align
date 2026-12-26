import { describe, expect, it } from "vitest";
import { adoOrganisation, designSource, isDesignUrl, parseAdoWorkItemUrl } from "./urls";

describe("url validation", () => {
  it("accepts any https design link, not only Figma", () => {
    expect(isDesignUrl("https://www.figma.com/design/AbC/Pricing?node-id=1-2")).toBe(true);
    expect(isDesignUrl("https://claude.ai/public/artifacts/abc")).toBe(true);
    expect(isDesignUrl("https://chatgpt.com/canvas/shared/abc")).toBe(true);
    expect(isDesignUrl(" https://pricing-demo.vercel.app ")).toBe(true);
  });

  it("rejects design links that are not https or that hide their real address", () => {
    expect(isDesignUrl("http://www.figma.com/design/AbC")).toBe(false);
    expect(isDesignUrl("javascript:alert(1)")).toBe(false);
    expect(isDesignUrl("data:text/html,hi")).toBe(false);
    expect(isDesignUrl("not a link")).toBe(false);
    // Looks like Figma, but opens evil.example.
    expect(isDesignUrl("https://www.figma.com@evil.example/design/x")).toBe(false);
  });

  it("rejects addresses that a browser would open somewhere else", () => {
    // Without "//" these open a page of this app, not of figma.com.
    for (const url of ["https:figma.com/design/x", "https:/figma.com/design/x", "https:\\\\figma.com/x", "https:///figma.com/x"]) {
      expect(isDesignUrl(url), url).toBe(false);
      expect(designSource(url), url).toBe("link");
    }
    expect(parseAdoWorkItemUrl("https:dev.azure.com/contoso/Events/_workitems/edit/1")).toBeNull();
    // Hidden characters: a line break, and one that reverses the text after it.
    expect(isDesignUrl("https://figma.com/a\nb")).toBe(false);
    expect(isDesignUrl("https://figma.com/\u202Egpj.exe")).toBe(false);
    expect(isDesignUrl("HTTPS://figma.com/design/x")).toBe(true);
  });

  it("names the tool only when the address really belongs to it, otherwise shows the address", () => {
    expect(designSource("https://www.figma.com/design/AbC")).toBe("Figma");
    expect(designSource("https://figma.com/file/AbC")).toBe("Figma");
    expect(designSource("https://claude.ai/public/artifacts/abc")).toBe("Claude");
    expect(designSource("https://chatgpt.com/canvas/shared/abc")).toBe("ChatGPT");
    expect(designSource("https://www.pricing-demo.vercel.app/x")).toBe("pricing-demo.vercel.app");
    expect(designSource("https://figma.com.evil.example/design/x")).toBe("figma.com.evil.example");
    expect(designSource("https://notclaude.ai/x")).toBe("notclaude.ai");
    expect(designSource("nonsense")).toBe("link");
  });

  it("parses ADO work item ids from both URL styles", () => {
    expect(parseAdoWorkItemUrl("https://dev.azure.com/contoso/Events/_workitems/edit/4821")).toBe(4821);
    expect(parseAdoWorkItemUrl("https://contoso.visualstudio.com/Events/_workitems/edit/77/")).toBe(77);
    expect(parseAdoWorkItemUrl("https://example.com/_workitems/edit/1")).toBeNull();
    expect(parseAdoWorkItemUrl("https://dev.azure.com/contoso/Events/_boards")).toBeNull();
  });

  it("names the Azure DevOps organisation the same way for both kinds of address", () => {
    expect(adoOrganisation("https://dev.azure.com/Contoso/Events/_workitems/edit/77")).toBe("contoso");
    expect(adoOrganisation("https://contoso.visualstudio.com/Events/_workitems/edit/77")).toBe("contoso");
  });
});
