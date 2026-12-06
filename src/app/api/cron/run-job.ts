import "server-only";
import * as Sentry from "@sentry/nextjs";
import { eq } from "drizzle-orm";
import { scrubText } from "@/lib/sentry/options";
import { getAdminDb } from "@/server/db/admin-client";
import { cronRun } from "@/server/db/schema/admin";

export type CronJobOutcome<T> =
  | { ok: true; runId: string; result: T }
  | { ok: false; runId: string | null; error: string };

const MAX_ERROR_LENGTH = 1000;

function describe(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return scrubText(text).slice(0, MAX_ERROR_LENGTH);
}

/**
 * Runs one cron job and records it in `cron_run`: `running` first, then
 * `succeeded` or `failed` with the error. Phase 2 catches up from the last
 * successful run. Failures are reported to Sentry and returned, never thrown.
 */
export async function runCronJob<T>(job: string, fn: () => Promise<T>): Promise<CronJobOutcome<T>> {
  const db = getAdminDb();
  let runId: string | null = null;
  try {
    const [run] = await db.insert(cronRun).values({ job }).returning({ id: cronRun.id });
    runId = run!.id;
    const result = await fn();
    await db.update(cronRun).set({ status: "succeeded", finishedAt: new Date() }).where(eq(cronRun.id, runId));
    return { ok: true, runId, result };
  } catch (error) {
    const message = describe(error);
    Sentry.captureException(error, { tags: { area: "cron", job } });
    if (runId) {
      await db
        .update(cronRun)
        .set({ status: "failed", finishedAt: new Date(), error: message })
        .where(eq(cronRun.id, runId))
        .catch((recordError: unknown) => Sentry.captureException(recordError, { tags: { area: "cron", job } }));
    }
    return { ok: false, runId, error: message };
  }
}
