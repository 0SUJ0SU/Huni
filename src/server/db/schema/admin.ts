/**
 * Admin-only tables. No grants to app_user, and RLS enabled
 * with no policy, so even an accidental grant shows nothing. Only the admin
 * client (cron, demo clone and cleanup) touches them.
 */
import { boolean, index, pgEnum, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { newId } from "../id";

export const demoLaunch = pgTable(
  "demo_launch",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => newId()),
    ipHash: text("ip_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("demo_launch_ip_hash_created_at_idx").on(t.ipHash, t.createdAt)],
).enableRLS();

export const cronRunStatus = pgEnum("cron_run_status", ["running", "succeeded", "failed"]);

export const cronRun = pgTable(
  "cron_run",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => newId()),
    job: text("job").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    status: cronRunStatus("status").notNull().default("running"),
    error: text("error"),
  },
  (t) => [index("cron_run_job_started_at_idx").on(t.job, t.startedAt)],
).enableRLS();

/**
 * Join page lookups, for the rate limit of 10 failed lookups per key in 10
 * minutes. `key_hash` is an HMAC of the IP, plus the user id when signed in,
 * keyed from the auth secret. Only app_invite_lookup() writes here, as a
 * SECURITY DEFINER function. Rows are pruned daily after 24 hours.
 */
export const joinAttempt = pgTable(
  "join_attempt",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => newId()),
    keyHash: text("key_hash").notNull(),
    ok: boolean("ok").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("join_attempt_key_hash_created_at_idx").on(t.keyHash, t.createdAt)],
).enableRLS();

/**
 * Storage prefixes (`<environment>/org/<orgId>/`) of demo orgs the cleanup deleted, still to
 * be emptied. Written in the cleanup transaction and deleted once the files
 * are gone, so a failed delete is tried again on the next run.
 */
export const storageCleanup = pgTable("storage_cleanup", {
  prefix: text("prefix").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}).enableRLS();
