import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** A db handle or an open transaction: services accept either. */
export type Conn = DB | Tx;

/** Neon URLs say sslmode=require, which pg already treats as verify-full; say so explicitly. */
export const strictSsl = (url: string | undefined) => url?.replace("sslmode=require", "sslmode=verify-full");

export function createDb(url: string | undefined): { db: DB; pool: Pool } {
  // Pooled (-pooler) URL for app traffic. node-postgres gives real interactive
  // transactions, which change acceptance needs. The pool connects lazily.
  const pool = new Pool({ connectionString: strictSsl(url), max: 5 });
  return { db: drizzle(pool, { schema }), pool };
}

const g = globalThis as unknown as { alignDb?: ReturnType<typeof createDb> };
if (!g.alignDb) {
  g.alignDb = createDb(process.env.DATABASE_URL);
  attachDatabasePool(g.alignDb.pool); // Vercel Fluid: release idle clients before suspend
}

export const db = g.alignDb.db;
