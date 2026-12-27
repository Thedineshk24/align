import { createDatabaseConnector } from "@aws-amplifygen3/db-js";
import type { PoolConfig } from "pg";

/** Neon URLs say sslmode=require, which pg already treats as verify-full; say so explicitly. */
const strictSsl = (url: string) => url.replace("sslmode=require", "sslmode=verify-full");

/**
 * Where the database is: the address in DATABASE_URL or, without one, the database Amplify runs beside the app.
 * Nothing is contacted until the first query, so the app can be built without a database.
 */
export function poolConfig(): PoolConfig {
  const { DATABASE_URL, AMPLIFY_BACKEND_BRANCH_ARN, AMPLIFY_DATABASE_HOST, AMPLIFY_DATABASE_PORT, AMPLIFY_DATABASE_NAME } = process.env;
  if (DATABASE_URL) return { connectionString: strictSsl(DATABASE_URL), max: 5 };
  if (!AMPLIFY_BACKEND_BRANCH_ARN || !AMPLIFY_DATABASE_HOST) return { max: 5 };

  // The same settings as the connector's own pgConfig(), which cannot be used here: it asks AWS for a password at once.
  const connector = createDatabaseConnector();
  return {
    host: AMPLIFY_DATABASE_HOST,
    port: Number(AMPLIFY_DATABASE_PORT),
    database: AMPLIFY_DATABASE_NAME,
    user: "amplify_admin",
    // Asked for at each new connection. The connector keeps one until shortly before it expires.
    password: async () => (await connector.credentials()).password,
    ssl: { rejectUnauthorized: true },
    max: 5,
    connectionTimeoutMillis: 15_000,
  };
}
