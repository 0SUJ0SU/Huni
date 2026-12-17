import { pruneRateLimits } from "@/server/auth/rate-limit";
import { hasCronSecret } from "@/server/cron/secret";
import { cleanUpExpiredDemos } from "@/server/demo/cleanup";
import { runCronJob } from "../run-job";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The one Vercel Cron route (vercel.json). Vercel calls it with
 * `Authorization: Bearer <CRON_SECRET>`, and anything else gets a 401. It's
 * safe to call again, since each run deletes whatever is overdue by then:
 * expired demos, old demo_launch rows and rate_limit rows older than a day.
 */
export async function GET(request: Request): Promise<Response> {
  if (!hasCronSecret(request)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const outcome = await runCronJob("daily", async () => {
    const demos = await cleanUpExpiredDemos();
    const deletedRateLimits = await pruneRateLimits();
    return { ...demos, deletedRateLimits };
  });
  if (!outcome.ok) return Response.json({ ok: false, runId: outcome.runId }, { status: 500 });
  const { deletedOrgs, deletedUsers, deletedOrphanUsers, deletedLaunches, deletedRateLimits } = outcome.result;
  return Response.json({ ok: true, runId: outcome.runId, deletedOrgs, deletedUsers, deletedOrphanUsers, deletedLaunches, deletedRateLimits });
}
