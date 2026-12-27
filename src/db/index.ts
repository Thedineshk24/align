import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import { poolConfig } from "./connection";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
/** A db handle or an open transaction: services accept either. */
export type Conn = DB | Tx;

export function createDb(config: PoolConfig): { db: DB; pool: Pool } {
  // node-postgres gives real interactive transactions, which change acceptance needs. The pool connects lazily.
  const pool = new Pool(config);
  // Hosts and databases drop connections nobody is using. Unheard, that error would end the process; the pool replaces them.
  pool.on("error", (e) => console.error(`[db] an idle connection was lost (${e.name})`));
  return { db: drizzle(pool, { schema }), pool };
}

const g = globalThis as unknown as { alignDb?: ReturnType<typeof createDb> };
g.alignDb ??= createDb(poolConfig());

export const db = g.alignDb.db;
