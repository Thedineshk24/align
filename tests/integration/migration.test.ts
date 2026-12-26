import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../db-guard";

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
// Makes and removes its own databases, so only on a database server on this computer.
const local = Boolean(url) && ["localhost", "127.0.0.1"].includes(new URL(url!).hostname);

const tags = (JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string }[] }).entries.map((e) => e.tag);
const at = tags.findIndex((t) => t.endsWith("organizations"));

describe.skipIf(!local)("the update that adds organizations", () => {
  const names = ["align_mig_full", "align_mig_empty"];
  const server = new Pool({ connectionString: url, max: 1 });
  const pools: Pool[] = [];

  async function apply(pool: Pool, list: string[]) {
    for (const tag of list) {
      const c = await pool.connect();
      try {
        await c.query("begin"); // drizzle also runs migrations in one transaction
        for (const s of readFileSync(`drizzle/${tag}.sql`, "utf8").split("--> statement-breakpoint")) if (s.trim()) await c.query(s);
        await c.query("commit");
      } finally {
        c.release();
      }
    }
  }

  beforeAll(async () => {
    assertTestDatabase();
    expect(at).toBeGreaterThan(0);
    for (const n of names) {
      await server.query(`drop database if exists ${n} with (force)`);
      await server.query(`create database ${n}`);
      const u = new URL(url!);
      u.pathname = `/${n}`;
      pools.push(new Pool({ connectionString: u.toString(), max: 1 }));
      await apply(pools.at(-1)!, tags.slice(0, at));
    }
  });
  afterAll(async () => {
    for (const p of pools) await p.end();
    for (const n of names) await server.query(`drop database if exists ${n} with (force)`);
    await server.end();
  });

  it("moves existing work into one organization and keeps every number", async () => {
    const db = pools[0];
    await db.query(`
      insert into "user"(id, name, email) values ('u1', 'Priya', 'priya@old.test'), ('u2', 'Bo', 'bo@old.test');
      insert into user_role values ('u1', 'admin');
      insert into project(id, key, name, owner_id) values ('11111111-1111-4111-8111-111111111111', 'EVT', 'Events', 'u1'), ('22222222-2222-4222-8222-222222222222', 'OPS', 'Operations', 'u2');
      insert into project_member(project_id, user_id) values ('11111111-1111-4111-8111-111111111111', 'u1'), ('11111111-1111-4111-8111-111111111111', 'u2');
      insert into feature(id, project_id, name) values ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'Workshops');
      insert into requirement(id, project_id, feature_id, owner_id, created_by)
        select ('44444444-4444-4444-8444-44444444444' || n)::uuid, '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'u1', 'u1' from generate_series(1, 3) n;
      insert into change_request(id, project_id, requirement_id, kind, title, business_rule, acceptance_criteria, design_refs, author_id)
        select ('55555555-5555-4555-8555-55555555555' || n)::uuid, '11111111-1111-4111-8111-111111111111', ('44444444-4444-4444-8444-44444444444' || n)::uuid, 'baseline', 'T', 'R', '[]', '[]', 'u1' from generate_series(1, 3) n;
      insert into requirement_version(id, requirement_id, version, title, business_rule, acceptance_criteria, design_refs, change_request_id, accepted_by)
        values ('66666666-6666-4666-8666-666666666666', '44444444-4444-4444-8444-444444444441', 1, 'T', 'R', '[]', '[]', '55555555-5555-4555-8555-555555555551', 'u1');
      update change_request set status = 'accepted', resulting_version_id = '66666666-6666-4666-8666-666666666666' where id = '55555555-5555-4555-8555-555555555551';
      insert into decision(project_id, description, reason, owner_id) values ('11111111-1111-4111-8111-111111111111', 'D', 'R', 'u1');`);
    const before = (await db.query("select id, number, status from change_request order by number")).rows;

    await apply(db, tags.slice(at, at + 1));

    const orgs = (await db.query("select id, name, kind from organization")).rows;
    expect(orgs).toMatchObject([{ name: "My organization", kind: "private" }]);
    for (const t of ['"user"', "project", "project_member", "requirement", "change_request", "decision"])
      expect((await db.query(`select distinct org_id from ${t}`)).rows, t).toEqual([{ org_id: orgs[0].id }]);
    expect((await db.query("select id, number, status from change_request order by number")).rows).toEqual(before);
    expect((await db.query("select requirement, change, decision from org_counter")).rows).toEqual([{ requirement: 3, change: 3, decision: 1 }]);

    // The history protection is still there, and new rows must name their organization.
    await expect(db.query("update change_request set title = 'x' where status = 'accepted'")).rejects.toThrow(/immutable/);
    await expect(db.query("delete from requirement_version")).rejects.toThrow(/immutable/);
    await expect(db.query(`insert into "user"(id, name, email) values ('u3', 'No', 'no@old.test')`)).rejects.toThrow(/org_id/);
  });

  it("adds no organization to a new installation", async () => {
    await apply(pools[1], tags.slice(at, at + 1));
    expect((await pools[1].query("select 1 from organization")).rows).toEqual([]);
    expect((await pools[1].query("select 1 from org_counter")).rows).toEqual([]);
  });
});
