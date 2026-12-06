import { timingSafeEqual } from "node:crypto";
import { sentryEnvironment } from "@/lib/sentry/options";

export const dynamic = "force-dynamic";

/** Throws so a Sentry event can be checked from each environment (spec section 12). */
class SentryTestError extends Error {
  constructor(environment: string) {
    super(`Sentry test error from ${environment}`);
    this.name = "SentryTestError";
  }
}

function hasCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Previews and local dev: always throws. Production: 404 unless the request
 * carries the CRON_SECRET bearer, so the public can't fill the Sentry quota.
 */
export function GET(request: Request): Response {
  const environment = sentryEnvironment(process.env.VERCEL_ENV);
  if (environment === "production" && !hasCronSecret(request)) return new Response(null, { status: 404 });
  throw new SentryTestError(environment);
}
