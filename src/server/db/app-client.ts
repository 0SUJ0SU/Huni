import "server-only";
import { Pool } from "@neondatabase/serverless";
import * as Sentry from "@sentry/nextjs";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import { checkAppRole } from "./boot-guard";
import { appDatabaseUrl } from "./env";
import * as huniSchema from "./schema/huni";

/**
 * The app client: connects as app_user, so RLS applies. Only `withOrg()` and
 * the Better Auth config may import this (lint guard). Uses the WebSocket Pool
 * because withOrg() needs interactive transactions; Node 22+ has a built-in
 * WebSocket, so no `ws` constructor is configured.
 */

export type AppDb = NeonDatabase<typeof huniSchema>;

let pool: Pool | undefined;
let db: AppDb | undefined;
let guard: Promise<void> | undefined;

export function getAppPool(): Pool {
  pool ??= new Pool({ connectionString: appDatabaseUrl(), max: 5, idleTimeoutMillis: 10_000 });
  return pool;
}

export function getAppDb(): AppDb {
  db ??= drizzle({ client: getAppPool(), schema: huniSchema });
  return db;
}

/** Runs the boot guard once per process; a failed check is retried on the next call. */
export function ensureSafeAppRole(): Promise<void> {
  guard ??= checkAppRole(getAppPool()).then(
    () => undefined,
    (error: unknown) => {
      guard = undefined;
      // The check that stops "policies silently do nothing" (spec section 4): always reported.
      Sentry.captureException(error, { tags: { area: "boot-guard" }, level: "fatal" });
      throw error;
    },
  );
  return guard;
}
