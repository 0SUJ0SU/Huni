import "server-only";
import { auth, ensureAuthReady } from "./better-auth";

/** The longest rate window is a minute, so a day leaves plenty of margin. */
export const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes rate_limit rows whose last request is older than a day, for the
 * daily cron. Through Better Auth's own adapter, like every write to its
 * tables. Returns how many rows it deleted.
 */
export async function pruneRateLimits(now: Date = new Date()): Promise<number> {
  await ensureAuthReady();
  const ctx = await auth.$context;
  return ctx.adapter.deleteMany({
    model: "rateLimit",
    where: [{ field: "lastRequest", operator: "lt", value: now.getTime() - RATE_LIMIT_RETENTION_MS }],
  });
}
