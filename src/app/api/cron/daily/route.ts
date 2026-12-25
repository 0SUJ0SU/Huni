import { clearGooglePictures } from "@/server/auth/google-pictures";
import { pruneRateLimits } from "@/server/auth/rate-limit";
import { hasCronSecret } from "@/server/cron/secret";
import { cleanUpExpiredDemos, emptyDeletedDemoStorage } from "@/server/demo/cleanup";
import { pruneJoinAttempts } from "../join-attempts";
import { runCronJob } from "../run-job";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The one Vercel Cron route (vercel.json). Vercel calls it with
 * `Authorization: Bearer <CRON_SECRET>`, and anything else gets a 401. It's
 * safe to call again, since each run deletes whatever is overdue by then:
 * expired demos and then their stored files, old demo_launch rows, and
 * rate_limit and join_attempt rows older than a day, and Google picture links
 * saved before Huni stopped keeping them. Expired invite codes stay
 * as history.
 */
export async function GET(request: Request): Promise<Response> {
  if (!hasCronSecret(request)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const outcome = await runCronJob("daily", async () => {
    const demos = await cleanUpExpiredDemos();
    // After the cleanup has committed, so files go only for orgs that are really gone.
    const files = await emptyDeletedDemoStorage();
    const deletedRateLimits = await pruneRateLimits();
    const deletedJoinAttempts = await pruneJoinAttempts();
    const clearedGooglePictures = await clearGooglePictures();
    return { ...demos, ...files, deletedRateLimits, deletedJoinAttempts, clearedGooglePictures };
  });
  if (!outcome.ok) return Response.json({ ok: false, runId: outcome.runId }, { status: 500 });
  const r = outcome.result;
  return Response.json({
    ok: true,
    runId: outcome.runId,
    deletedOrgs: r.deletedOrgs,
    deletedUsers: r.deletedUsers,
    deletedOrphanUsers: r.deletedOrphanUsers,
    deletedLaunches: r.deletedLaunches,
    emptiedPrefixes: r.emptiedPrefixes,
    deletedFiles: r.deletedFiles,
    failedPrefixes: r.failedPrefixes,
    deletedRateLimits: r.deletedRateLimits,
    deletedJoinAttempts: r.deletedJoinAttempts,
    clearedGooglePictures: r.clearedGooglePictures,
  });
}
