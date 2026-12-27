/**
 * Copies the migrations in drizzle/ to migrations/, under the names AWS Amplify needs. Amplify applies that folder
 * itself on every deployment. `npm run db:generate` runs this; never edit migrations/ by hand.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** @returns {{ name: string, sql: string }[]} */
export function amplifyMigrations() {
  const { entries } = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
  return entries.map(({ when, tag }) => ({
    // 0003_truncate_guard, written on 2026-12-09 at 12:44:13 UTC: 20261209124413_truncate_guard.sql
    name: `${new Date(when).toISOString().replace(/\D/g, "").slice(0, 14)}_${tag.replace(/^\d+_/, "")}.sql`,
    sql: readFileSync(`drizzle/${tag}.sql`, "utf8"),
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = amplifyMigrations();
  rmSync("migrations", { recursive: true, force: true });
  mkdirSync("migrations");
  for (const { name, sql } of files) writeFileSync(`migrations/${name}`, sql);
  console.log(`migrations/: ${files.length} files`);
}
