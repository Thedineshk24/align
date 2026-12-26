// Read-only: reports the target endpoint, table counts and DB size. Never prints the URL.
// Usage: node --env-file=.env.local scripts/db-inspect.mjs
import pg from "pg";

const url = (process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL)?.replace("sslmode=require", "sslmode=verify-full");
const client = new pg.Client({ connectionString: url });
await client.connect();
const { rows: tables } = await client.query(`
  select table_schema, count(*)::int as n from information_schema.tables
  where table_schema not in ('information_schema', 'pg_catalog') group by 1 order by 1`);
const { rows: migrations } = await client.query(
  `select count(*)::int as n from drizzle.__drizzle_migrations`).catch(() => ({ rows: [{ n: 0 }] }));
const { rows: [size] } = await client.query(`select pg_size_pretty(pg_database_size(current_database())) as size`);
await client.end();
console.log({
  endpoint: new URL(url).hostname.split(".")[0],
  branch: process.env.NEON_BRANCH,
  tables,
  migrationsApplied: migrations[0].n,
  size: size.size,
});
