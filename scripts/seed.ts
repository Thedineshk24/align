/**
 * Seeds the synthetic "Events (pilot)" demo project (key EVT) into a test database.
 *
 * Usage: npm run db:seed   (tsx --env-file=.env.local scripts/seed.ts)
 *
 * Safety: refuses to run unless NEON_BRANCH is "qa" or "qa-test", or the database is on this computer; prints only the endpoint id.
 * Idempotent: never deletes anything (requirement_version and audit_event are immutable).
 * If EVT exists it is reused; example requirements are only added when the project has none.
 */
import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { count, eq, and } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { Actor } from "@/features/access";
import * as schema from "@/db/schema";
import { account, feature, project, requirement, type Role, user, userRole } from "@/db/schema";
import { createProject, createFeature, setProjectMember } from "@/features/admin/service";
import { acceptChange, updateProposal } from "@/features/change-requests/service";
import { createOrganization } from "@/features/organizations/service";
import { addWorkItem, createRequirement } from "@/features/requirements/service";

type DB = NodePgDatabase<typeof schema>;

const PEOPLE: { name: string; email: string; roles: Role[] }[] = [
  { name: "Admin", email: "admin@align.test", roles: ["admin"] },
  { name: "Priya Product", email: "priya@align.test", roles: ["product"] },
  { name: "Uma UX", email: "uma@align.test", roles: ["ux"] },
  { name: "Felix Frontend", email: "felix@align.test", roles: ["frontend"] },
  { name: "Bo Backend", email: "bo@align.test", roles: ["backend"] },
  { name: "Quinn QA", email: "quinn@align.test", roles: ["qa"] },
];

/** Creates the user with a credential account if the email is new; otherwise reuses it. */
async function ensureUser(db: DB, p: (typeof PEOPLE)[number], password: string, orgId: string): Promise<Actor> {
  const [existing] = await db.select({ id: user.id, orgId: user.orgId }).from(user).where(eq(user.email, p.email));
  if (existing) {
    console.log(`  user ${p.email}: exists`);
    return { id: existing.id, name: p.name, email: p.email, roles: p.roles, orgId: existing.orgId, orgKind: "private" };
  }
  const id = randomUUID();
  const hashed = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.insert(user).values({ id, orgId, name: p.name, email: p.email, emailVerified: true });
    await tx.insert(userRole).values(p.roles.map((role) => ({ userId: id, role })));
    await tx.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hashed });
  });
  console.log(`  user ${p.email}: created`);
  return { id, name: p.name, email: p.email, roles: p.roles, orgId, orgKind: "private" };
}

/** The organization of the sample people if they exist already, otherwise a new one. */
async function ensureOrganization(db: DB): Promise<string> {
  const [known] = await db.select({ id: user.orgId }).from(user).where(eq(user.email, PEOPLE[0].email));
  if (known) return known.id;
  return (await createOrganization(db, { name: "Align sample", kind: "private" })).id;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set in .env.local.");
  const branch = process.env.NEON_BRANCH ?? "";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  if (!local && !["qa", "qa-test"].includes(branch)) throw new Error(`Refusing to seed: NEON_BRANCH is "${branch}", expected "qa" or "qa-test".`);
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 12) throw new Error("SEED_PASSWORD must be set in .env.local (at least 12 characters).");

  console.log(`Target: Neon endpoint "${new URL(url).hostname.split(".")[0]}" (${local ? "this computer" : `branch ${branch}`})`);
  const pool = new Pool({ connectionString: url.replace("sslmode=require", "sslmode=verify-full"), max: 2 });
  const db = drizzle(pool, { schema });
  try {
    console.log("Users:");
    const actors = new Map<string, Actor>();
    const orgId = await ensureOrganization(db);
    for (const p of PEOPLE) actors.set(p.name, await ensureUser(db, p, password, orgId));
    const admin = actors.get("Admin")!;
    const priya = actors.get("Priya Product")!;
    const others = [...actors.values()].filter((a) => a.id !== priya.id);

    console.log("Project:");
    let [proj] = await db.select().from(project).where(and(eq(project.key, "EVT"), eq(project.orgId, orgId)));
    if (proj) {
      console.log("  EVT exists: skipping creation.");
    } else {
      proj = await createProject(db, admin, { key: "EVT", name: "Events (pilot)", description: "Synthetic demo data for QA.", ownerId: priya.id });
      for (const a of others) await setProjectMember(db, admin, proj.id, a.id, true);
      console.log("  EVT created with 6 members.");
    }

    let [feat] = await db.select().from(feature).where(and(eq(feature.projectId, proj.id), eq(feature.name, "Workshops")));
    if (!feat) feat = await createFeature(db, priya, { projectId: proj.id, name: "Workshops", description: "Workshop booking and pricing." });
    console.log("Feature: Workshops ready.");

    const [{ n }] = await db.select({ n: count() }).from(requirement).where(eq(requirement.projectId, proj.id));
    if (n > 0) {
      console.log(`Requirements: ${n} already exist, skipping examples.`);
    } else {
      console.log("Requirements:");
      const stakeholderIds = others.map((a) => a.id);
      const priceReq = await createRequirement(db, priya, {
        projectId: proj.id,
        featureId: feat.id,
        title: "Workshop price validation",
        businessRule: "Workshop prices must be checked against the venue price list before a booking is confirmed.",
        notes: "Synthetic example.",
        criteria: ["Prices below the venue minimum are rejected with a clear message", "The booking summary shows the validated price before confirmation"],
        stakeholderIds,
      });
      // The baseline draft gets a Figma reference, is agreed at v1 and gets an ADO link.
      const draft = await updateProposal(db, priya, priceReq.changeRequestId, 1, {
        designRefs: [
          {
            id: randomUUID(),
            url: "https://www.figma.com/design/AbC123/Workshop-pricing?node-id=1-2",
            label: "Pricing form",
            figmaVersion: "v1",
          },
        ],
      });
      await acceptChange(db, priya, priceReq.changeRequestId, { expectedRevision: draft.revision, reason: "Agreed at kickoff." });
      await addWorkItem(db, actors.get("Bo Backend")!, {
        requirementId: priceReq.requirementId,
        url: "https://dev.azure.com/contoso/Events/_workitems/edit/1001",
        relation: "implements",
        title: "Validate workshop prices",
        type: "User Story",
      });
      console.log(`  REQ-${priceReq.number} "Workshop price validation": agreed at v1, Figma and ADO linked.`);

      const capReq = await createRequirement(db, priya, {
        projectId: proj.id,
        featureId: feat.id,
        title: "Workshop capacity limits",
        businessRule: "A workshop cannot take more bookings than its room capacity.",
        criteria: ["Bookings beyond room capacity are refused"],
        stakeholderIds,
      });
      console.log(`  REQ-${capReq.number} "Workshop capacity limits": draft baseline.`);
    }
    console.log("Seed complete.");
  } finally {
    await pool.end();
  }
}

main().catch((e: unknown) => {
  console.error(`Seed failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});
