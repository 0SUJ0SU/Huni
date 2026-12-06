import { hasCronSecret } from "@/server/cron/secret";
import { cleanUpExpiredDemos } from "@/server/demo/cleanup";
import { runCronJob } from "../run-job";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The one Vercel Cron route (vercel.json). Vercel calls it with
 * `Authorization: Bearer <CRON_SECRET>`; anything else gets a 401.
 * Safe to call again: each run deletes whatever is overdue by then.
 */
export async function GET(request: Request): Promise<Response> {
  if (!hasCronSecret(request)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const outcome = await runCronJob("daily", () => cleanUpExpiredDemos());
  if (!outcome.ok) return Response.json({ ok: false, runId: outcome.runId }, { status: 500 });
  const { deletedOrgs, deletedUsers, deletedLaunches } = outcome.result;
  return Response.json({ ok: true, runId: outcome.runId, deletedOrgs, deletedUsers, deletedLaunches });
}
