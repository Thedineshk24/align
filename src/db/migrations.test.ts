import { readFileSync, readdirSync } from "node:fs";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { amplifyMigrations } from "../../scripts/amplify-migrations.mjs";
import * as schema from "./schema";

describe("migrations", () => {
  it("are the same on Amplify as everywhere else (run npm run db:generate)", () => {
    const expected = amplifyMigrations();
    expect(expected.length).toBeGreaterThan(5);
    expect(readdirSync("migrations").sort()).toEqual(expected.map((m) => m.name));
    for (const m of expected) expect(readFileSync(`migrations/${m.name}`, "utf8")).toBe(m.sql);
  });

  it("have names Amplify accepts, in the order they were written", () => {
    const names = amplifyMigrations().map((m) => m.name);
    for (const name of names) expect(name).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
    expect([...names].sort()).toEqual(names);
    expect(new Set(names.map((n) => n.slice(0, 14))).size).toBe(names.length);
  });

  // Amplify gives its database a public address. Row-level security without a policy shows outsiders nothing.
  it("close every table to everyone but the app", () => {
    const sql = amplifyMigrations().map((m) => m.sql).join("\n");
    const tables = Object.values(schema).filter((t) => is(t, PgTable)).map((t) => getTableName(t as PgTable));
    expect(tables.length).toBeGreaterThan(15);
    for (const t of tables) expect(sql).toContain(`ALTER TABLE "${t}" ENABLE ROW LEVEL SECURITY;`);
    expect(sql).not.toMatch(/CREATE POLICY|GRANT /i);
  });
});
