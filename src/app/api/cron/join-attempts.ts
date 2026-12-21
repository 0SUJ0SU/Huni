import "server-only";
import { lt } from "drizzle-orm";
import { getAdminDb } from "@/server/db/admin-client";
import { joinAttempt } from "@/server/db/schema/admin";

/** The Join rate limit looks back 10 minutes, so a day leaves plenty of margin. */
export const JOIN_ATTEMPT_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Deletes join_attempt rows older than a day. Returns how many went. */
export async function pruneJoinAttempts(now: Date = new Date()): Promise<number> {
  const deleted = await getAdminDb()
    .delete(joinAttempt)
    .where(lt(joinAttempt.createdAt, new Date(now.getTime() - JOIN_ATTEMPT_RETENTION_MS)))
    .returning({ id: joinAttempt.id });
  return deleted.length;
}
