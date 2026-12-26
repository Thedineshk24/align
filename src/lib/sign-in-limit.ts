import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimit } from "@/db/schema";

const MAX = 20;
/** Better Auth prunes rate_limit rows older than its longest window (also 300 s), so do not raise this alone. */
const WINDOW_MS = 300_000;

// Hashed: whatever is typed into the email box becomes a short key, not stored text.
const keyFor = (email: string) => `account|${createHash("sha256").update(email.trim().toLowerCase()).digest("hex")}`;

/**
 * Counts a password attempt against the account, whoever makes it. Better Auth's own limit is per
 * network address, which a caller can fake on hosts that pass X-Forwarded-For through unchanged.
 * One atomic statement, so parallel guesses cannot slip past. Unknown emails count the same way
 * and reveal nothing. Returns the seconds to wait, or null when the attempt may go ahead.
 */
export async function countSignInAttempt(email: string): Promise<number | null> {
  const now = Date.now();
  const expired = sql`${rateLimit.lastRequest} <= ${now - WINDOW_MS}`;
  const [row] = await db
    .insert(rateLimit)
    .values({ id: randomUUID(), key: keyFor(email), count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimit.count} + 1 end`,
        // The window starts at the first attempt: waiting always helps, even while someone keeps trying.
        lastRequest: sql`case when ${expired} then ${now}::bigint else ${rateLimit.lastRequest} end`,
      },
    })
    .returning();
  if (row.count <= MAX) return null;
  return Math.max(1, Math.ceil((row.lastRequest + WINDOW_MS - now) / 1000));
}

export async function clearSignInAttempts(email: string) {
  await db.delete(rateLimit).where(eq(rateLimit.key, keyFor(email)));
}
