import { Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import { adminDatabaseUrl } from "./env";

/**
 * The admin client: the branch owner, which bypasses RLS. Only migrations,
 * demo clone and cleanup, and the cron route may import this (lint guard).
 */

export type AdminDb = NeonDatabase<Record<string, never>>;

let pool: Pool | undefined;
let db: AdminDb | undefined;

export function getAdminPool(): Pool {
  pool ??= new Pool({ connectionString: adminDatabaseUrl(), max: 3, idleTimeoutMillis: 10_000 });
  return pool;
}

export function getAdminDb(): AdminDb {
  db ??= drizzle({ client: getAdminPool() });
  return db;
}

export async function closeAdminPool(): Promise<void> {
  const p = pool;
  pool = undefined;
  db = undefined;
  await p?.end();
}
