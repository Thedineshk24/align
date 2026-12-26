import { AppError, pgCode } from "@/features/access";

/** Malformed id, number out of range, or a reference to something that is gone: a stale or altered form, not a fault. */
const STALE_FORM = new Set(["22P02", "22003", "23503"]);

/** What to tell the user about a failed action, or null when it is an unexpected fault to log. */
export function expectedMessage(e: unknown): string | null {
  if (e instanceof AppError) return e.message;
  if (STALE_FORM.has(pgCode(e) ?? "")) return "Something in this form is out of date or not valid. Nothing was saved. Reload the page and try again.";
  return null;
}
