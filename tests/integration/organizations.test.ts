import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { feature, project, projectMember, requirement } from "@/db/schema";
import { type Actor, AppError, pgCode } from "@/features/access";
import { createProject } from "@/features/admin/service";
import { proposeChange } from "@/features/change-requests/service";
import { recordDecision } from "@/features/discussions/service";
import { createOrganization } from "@/features/organizations/service";
import { createRequirement } from "@/features/requirements/service";
import { hasDb, makeOrg, makeTeam, makeUser, testDb } from "./fixtures";

type Team = Awaited<ReturnType<typeof makeTeam>>;

const failure = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  return e instanceof AppError ? e.code : e ? pgCode(e) : null;
};

describe.skipIf(!hasDb)("organizations", () => {
  const { db, pool } = hasDb ? testDb() : ({} as ReturnType<typeof testDb>);
  let a: Team;
  let b: Team;

  const requirementIn = (t: Team, title = "Workshop refunds", as: Actor = t.product) =>
    createRequirement(db, as, {
      projectId: t.project.id,
      featureId: t.feature.id,
      title,
      businessRule: "Attendees get a full refund up to 7 days before the workshop.",
      criteria: ["The refund amount is shown"],
    });

  beforeAll(async () => {
    a = await makeTeam(db, await makeOrg(db));
    b = await makeTeam(db, await makeOrg(db));
  });
  afterAll(() => pool?.end());

  it("numbers requirements, changes and decisions from 1 in each organization", async () => {
    for (const t of [a, b]) {
      const first = await requirementIn(t);
      const second = await requirementIn(t);
      expect([first.number, first.changeRequestNumber, second.number, second.changeRequestNumber]).toEqual([1, 1, 2, 2]);
      const decide = () =>
        recordDecision(db, t.product, { projectId: t.project.id, description: "Refund by card", reason: "Simplest", requirementIds: [first.requirementId] });
      expect([(await decide()).number, (await decide()).number]).toEqual([1, 2]);
    }
  });

  it("never gives two requirements the same number, also when they are created together", async () => {
    const t = await makeTeam(db, await makeOrg(db));
    const made = await Promise.all(Array.from({ length: 10 }, () => requirementIn(t)));
    expect(made.map((r) => r.number).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("does not use up a number when something is refused", async () => {
    const t = await makeTeam(db, await makeOrg(db));
    const r = await requirementIn(t);
    expect(await failure(proposeChange(db, t.product, { requirementId: r.requirementId, kind: "requirement" }))).toBe("invalid");
    expect(await failure(requirementIn(t, "   "))).toBe("invalid");
    expect(await requirementIn(t)).toMatchObject({ number: 2, changeRequestNumber: 2 });
  });

  it("lets two organizations use the same project key, but not one twice", async () => {
    const key = `K${randomUUID().slice(0, 5).toUpperCase()}`;
    const make = async (t: Team) => createProject(db, await makeUser(db, "Ada", ["admin"], t.org), { key, name: "Events", ownerId: t.product.id });
    await make(a);
    await make(b);
    expect(await failure(make(a))).toBe("conflict");
  });

  it("is refused by the database itself when people or projects of two organizations are mixed", async () => {
    const insert = (values: object) => ({ into: (table: Parameters<typeof db.insert>[0]) => failure(db.insert(table).values(values as never).execute()) });
    expect(await insert({ projectId: a.project.id, userId: b.product.id, orgId: a.org.id }).into(projectMember)).toBe("23503");
    expect(await insert({ projectId: a.project.id, userId: b.product.id, orgId: b.org.id }).into(projectMember)).toBe("23503");
    expect(await insert({ key: "MIX", name: "Mixed", ownerId: b.product.id, orgId: a.org.id }).into(project)).toBe("23503");
    const row = { number: 9_999, projectId: a.project.id, featureId: a.feature.id, createdBy: a.product.id };
    expect(await insert({ ...row, ownerId: a.product.id, orgId: b.org.id }).into(requirement)).toBe("23503");
    expect(await insert({ ...row, ownerId: b.product.id, orgId: a.org.id }).into(requirement)).toBe("23503");
    expect(await db.select().from(feature).where(eq(feature.projectId, a.project.id))).toHaveLength(1);
  });

  it("needs a name", async () => {
    expect(await failure(createOrganization(db, { name: "  ", kind: "private" }))).toBe("invalid");
  });
});
