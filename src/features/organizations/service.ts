import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Conn, DB } from "@/db";
import { ORG_KINDS, orgCounter, organization } from "@/db/schema";
import { type Actor, requireRole } from "@/features/access";
import { audit } from "@/features/events";
import { nameSchema, parseInput } from "@/features/validate";

export const orgNameSchema = nameSchema("The organization needs a name.");
const orgSchema = z.object({ name: orgNameSchema, kind: z.enum(ORG_KINDS) });

export async function createOrganization(conn: Conn, input: z.input<typeof orgSchema>) {
  const data = parseInput(orgSchema, input);
  return conn.transaction(async (tx) => {
    const [org] = await tx.insert(organization).values(data).returning();
    await tx.insert(orgCounter).values({ orgId: org.id });
    return { id: org.id, name: org.name, kind: org.kind };
  });
}

export async function renameOrganization(db: DB, actor: Actor, name: string) {
  requireRole(actor, "admin");
  const data = parseInput(orgNameSchema, name);
  await db.transaction(async (tx) => {
    await tx.update(organization).set({ name: data }).where(eq(organization.id, actor.orgId));
    await audit(tx, { projectId: null, actorId: actor.id, entityType: "organization", entityId: actor.orgId, action: "renamed", data: { name: data } });
  });
}

/**
 * The next REQ, CR or decision number of an organization. Call it inside the transaction that uses it,
 * after every check: a refusal then gives the number back. Others wait for that transaction to end.
 */
export async function nextNumber(conn: Conn, orgId: string, what: "requirement" | "change" | "decision"): Promise<number> {
  const [row] = await conn
    .update(orgCounter)
    .set({ [what]: sql`${orgCounter[what]} + 1` })
    .where(eq(orgCounter.orgId, orgId))
    .returning({ n: orgCounter[what] });
  if (!row) throw new Error("This organization has no counter.");
  return row.n;
}
