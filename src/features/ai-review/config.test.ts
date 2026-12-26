import { describe, expect, it } from "vitest";
import { aiConfig } from "./config";

const azure = { AZURE_RESOURCE_NAME: "contoso", AZURE_API_KEY: "a", AI_REVIEW_DEPLOYMENT: "reviewer" };

describe("aiConfig", () => {
  it("is off when nothing is set, or only part of it", () => {
    expect(aiConfig({})).toBeNull();
    expect(aiConfig({ GEMINI_API_KEY: "  " })).toBeNull();
    expect(aiConfig({ GEMINI_MODEL: "gemini-x" })).toBeNull();
    expect(aiConfig({ ...azure, AZURE_API_KEY: "" })).toBeNull();
  });

  it("uses Gemini when its key is set, with a model that can be changed", () => {
    expect(aiConfig({ GEMINI_API_KEY: " g " })).toEqual({ provider: "gemini", apiKey: "g", model: "gemini-3.5-flash-lite" });
    expect(aiConfig({ GEMINI_API_KEY: "g", GEMINI_MODEL: "gemini-3.8-flash" })?.model).toBe("gemini-3.8-flash");
    expect(aiConfig({ ...azure, GEMINI_API_KEY: "g" })?.provider).toBe("gemini");
  });

  it("still uses Azure where only Azure is set", () => {
    expect(aiConfig(azure)).toEqual({ provider: "azure", apiKey: "a", model: "reviewer", resourceName: "contoso" });
  });
});
