import "server-only";
import { createAzure } from "@ai-sdk/azure";
import { createGoogle } from "@ai-sdk/google";
import { generateText, Output } from "ai";
import { aiConfig } from "./config";
import { type Reviewer, reviewOutputSchema } from "./service";

/**
 * Gemini or Azure OpenAI through the Vercel AI SDK. Returns null when neither is
 * configured, which disables live analysis in the UI.
 */
export function configuredReviewer(): Reviewer | null {
  const config = aiConfig();
  if (!config) return null;
  const model =
    config.provider === "gemini"
      ? createGoogle({ apiKey: config.apiKey })(config.model)
      : createAzure({ resourceName: config.resourceName, apiKey: config.apiKey })(config.model);
  return {
    model: `${config.provider}:${config.model}`,
    async review({ system, user }) {
      const { output } = await generateText({
        model,
        system,
        prompt: user,
        output: Output.object({ schema: reviewOutputSchema }),
        // A busy provider refuses at once; wait and ask again within the time limit.
        maxRetries: 3,
        abortSignal: AbortSignal.timeout(45_000),
      });
      return output.findings;
    },
  };
}
