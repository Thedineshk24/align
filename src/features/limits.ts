import { createHmac } from "node:crypto";
import { lt, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { usageCount } from "@/db/schema";
import { type Actor, AppError, fail } from "@/features/access";

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export type Limit = { key: string; max: number; windowMs: number; message: string };

export class LimitReached extends AppError {
  constructor(readonly limit: Limit) {
    super("conflict", limit.message);
  }
}

/** Part of a key that comes from outside. Hashed with our secret: a plain hash of an address can be looked up. */
export const hashed = (value: string) => createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "").update(value).digest("hex").slice(0, 32);

/**
 * Counts one use against every limit, or against none of them when one is full. Each count is a single
 * statement that also checks the maximum, so uses that arrive together cannot slip past.
 */
export async function countUse(db: DB, limits: Limit[]): Promise<void> {
  const now = Date.now();
  let newWindow = false;
  await db.transaction(async (tx) => {
    // Always in the same order, so two uses never wait for each other in a circle.
    for (const limit of [...limits].sort((a, b) => (a.key < b.key ? -1 : 1))) {
      if (limit.max < 1) throw new LimitReached(limit);
      const [row] = await tx
        .insert(usageCount)
        .values({ key: limit.key, windowStart: new Date(Math.floor(now / limit.windowMs) * limit.windowMs), count: 1 })
        .onConflictDoUpdate({
          target: [usageCount.key, usageCount.windowStart],
          set: { count: sql`${usageCount.count} + 1` },
          setWhere: lt(usageCount.count, limit.max),
        })
        .returning({ count: usageCount.count });
      if (!row) throw new LimitReached(limit);
      if (row.count === 1) newWindow = true;
    }
  });
  // Nothing counts longer than a day.
  if (newWindow) await db.delete(usageCount).where(lt(usageCount.windowStart, new Date(now - 2 * DAY)));
}

/**
 * Limits for one visitor. Someone with an IPv6 connection may hold thousands of /64 addresses, so the /48 they
 * all share counts too. Keys come out in the order: address, network.
 */
export function visitorLimits(what: string, address: string | null, perAddress: number, perNetwork: number, message: string): Limit[] {
  if (!address) return [];
  const limits: Limit[] = [{ key: `${what}:address:${hashed(address)}`, max: perAddress, windowMs: HOUR, message }];
  if (address.includes(":")) limits.push({ key: `${what}:network:${hashed(address.split(":").slice(0, 3).join(":"))}`, max: perNetwork, windowMs: HOUR, message });
  return limits;
}

/**
 * Agreed history cannot be deleted, so a full database would stay full, for every organization in it.
 * The public stops while there is still room for the private ones. PUBLIC_STORAGE_MB says where.
 */
export async function requireRoom(db: DB) {
  const mb = Number(process.env.PUBLIC_STORAGE_MB?.trim() || 350);
  const { rows } = await db.execute<{ mb: number }>(sql`select (pg_database_size(current_database()) / 1048576)::int as mb`);
  if (rows[0].mb >= (Number.isFinite(mb) ? mb : 350)) fail("conflict", "There is no room for new work here right now. Everything already saved can still be read.");
}

/** Called for everything a person saves. Strangers can save only so much; a private organization has no limit. */
export async function countSave(db: DB, actor: Actor) {
  if (actor.orgKind === "private") return;
  await requireRoom(db);
  const busy = "A lot is being saved here right now. Try again in an hour.";
  await countUse(db, [
    { key: `write:org:${actor.orgId}`, max: 500, windowMs: DAY, message: "This organization has saved a lot today. Try again tomorrow." },
    { key: "write:hour", max: 1500, windowMs: HOUR, message: busy },
    { key: "write:day", max: 10_000, windowMs: DAY, message: "No more can be saved here today. Try again tomorrow." },
  ]);
}

/** One requirement may hold about 170,000 characters. Far less is plenty for trying Align out. */
export function requireSmall(actor: Actor, content: unknown) {
  if (actor.orgKind !== "private" && JSON.stringify(content).length > 20_000) fail("invalid", "This is too much text for a demo or a preview. Shorten it.");
}
