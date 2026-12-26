import "server-only";
import { revalidatePath } from "next/cache";
import { db, type DB } from "@/db";
import { type Actor, pgCode } from "@/features/access";
import { countSave } from "@/features/limits";
import { expectedMessage } from "@/lib/action-error";
import { requireActor } from "@/lib/session";

export type ActionState = { ok?: string; error?: string; at?: number } | null;

/**
 * Runs a mutation as the signed-in user. Expected failures (AppError) are shown to
 * the user; anything else is logged server-side and reported generically.
 */
export async function act(fn: (db: DB, actor: Actor) => Promise<string | void>): Promise<ActionState> {
  const actor = await requireActor();
  try {
    await countSave(db, actor);
    const ok = (await fn(db, actor)) ?? "Saved.";
    revalidatePath("/", "layout");
    return { ok, at: Date.now() };
  } catch (e) {
    const expected = expectedMessage(e);
    if (expected) return { error: expected, at: Date.now() };
    console.error("[action] unexpected error", e instanceof Error ? e.name : typeof e, pgCode(e) ?? "");
    return { error: "Something went wrong. Nothing was saved; please try again.", at: Date.now() };
  }
}

export const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};
