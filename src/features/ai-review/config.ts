/** Answers in seconds; the larger Flash models often took over 45 s when tried. GEMINI_MODEL overrides it. */
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export type AiConfig =
  | { provider: "gemini"; apiKey: string; model: string }
  | { provider: "azure"; apiKey: string; model: string; resourceName: string };

/** The AI provider this environment is set up for: Gemini first, then Azure OpenAI, otherwise none. */
export function aiConfig(env: Record<string, string | undefined> = process.env): AiConfig | null {
  const get = (name: string) => env[name]?.trim() || undefined;
  const gemini = get("GEMINI_API_KEY");
  if (gemini) return { provider: "gemini", apiKey: gemini, model: get("GEMINI_MODEL") ?? DEFAULT_GEMINI_MODEL };
  const [resourceName, apiKey, model] = [get("AZURE_RESOURCE_NAME"), get("AZURE_API_KEY"), get("AI_REVIEW_DEPLOYMENT")];
  return resourceName && apiKey && model ? { provider: "azure", apiKey, model, resourceName } : null;
}
