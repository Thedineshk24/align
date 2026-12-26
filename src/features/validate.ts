import { z } from "zod";
import { fail } from "@/features/access";

const words = (path: PropertyKey[] | undefined) => {
  const key = path?.findLast((p) => typeof p === "string") as string | undefined;
  return key?.replace(/([A-Z])/g, " $1").toLowerCase();
};

/** Plain wording for limits that have no message of their own. */
const plain: z.core.$ZodErrorMap = (iss) => {
  const field = words(iss.path);
  const what = field ? field[0].toUpperCase() + field.slice(1) : "This text";
  if (iss.code === "too_big" && iss.origin === "string") return `${what} can have at most ${iss.maximum} characters.`;
  if (iss.code === "too_big" && iss.origin === "array") return `Choose at most ${iss.maximum}.`;
  if (iss.code === "invalid_value") return `Choose one of the listed options${field ? ` for ${field}` : ""}.`;
  if (iss.code === "invalid_type" && iss.expected === "number") return `${what} must be a number.`;
  return "This form is out of date. Reload the page and try again.";
};

/** The checked input, or a refusal with the first problem in plain words. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input, { error: plain });
  return parsed.success ? parsed.data : fail("invalid", parsed.error.issues[0].message);
}
