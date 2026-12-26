import type { Conn } from "@/db";
import { auditEvent, notification } from "@/db/schema";

export async function audit(
  conn: Conn,
  e: { projectId: string | null; actorId: string; entityType: string; entityId: string; action: string; data?: Record<string, unknown> },
) {
  await conn.insert(auditEvent).values({ ...e, data: e.data ?? {} });
}

/** Durable in-app notifications. Recipients are de-duplicated; the actor never notifies themself. */
export async function notify(
  conn: Conn,
  actorId: string,
  userIds: Iterable<string>,
  n: { kind: string; title: string; href: string },
) {
  const ids = [...new Set(userIds)].filter((id) => id !== actorId);
  if (ids.length) await conn.insert(notification).values(ids.map((userId) => ({ userId, ...n })));
}
