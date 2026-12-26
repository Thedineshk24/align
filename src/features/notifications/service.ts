import { and, eq, exists, gte, isNull, like, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DB } from "@/db";
import { notification } from "@/db/schema";
import type { Actor } from "@/features/access";

/**
 * Marks the actor's notifications as read: all of them, or the one given. The inbox lists a
 * change once, so reading a change notification also covers the older ones about that change,
 * but never a newer one the reader has not seen.
 */
export async function markRead(db: DB, actor: Actor, notificationId?: string) {
  const own = and(eq(notification.userId, actor.id), isNull(notification.readAt));
  const shown = alias(notification, "shown");
  const covered = notificationId
    ? or(
        eq(notification.id, notificationId),
        and(
          like(notification.href, "/changes/%"),
          exists(
            db
              .select({ id: shown.id })
              .from(shown)
              .where(
                and(
                  eq(shown.id, notificationId),
                  eq(shown.userId, actor.id),
                  eq(shown.href, notification.href),
                  gte(shown.createdAt, notification.createdAt),
                ),
              ),
          ),
        ),
      )
    : undefined;
  await db.update(notification).set({ readAt: new Date() }).where(and(own, covered));
}
