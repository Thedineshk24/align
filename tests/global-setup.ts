import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { assertTestDatabase } from "./db-guard";

/** Applies migrations to the isolated qa-test branch before integration tests. */
export default async function setup() {
  if (!process.env.DATABASE_URL) {
    console.warn("[tests] No test database configured (.env.test.local); integration tests will be skipped.");
    return;
  }
  assertTestDatabase();
  const pool = new Pool({
    connectionString: (process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL)?.replace("sslmode=require", "sslmode=verify-full"),
  });
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  await pool.end();
}
