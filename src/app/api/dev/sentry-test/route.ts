import { sentryEnvironment } from "@/lib/sentry/options";
import { hasCronSecret } from "@/server/cron/secret";

export const dynamic = "force-dynamic";

/** Throws so a Sentry event can be checked from each environment (spec section 12). */
class SentryTestError extends Error {
  constructor(environment: string) {
    super(`Sentry test error from ${environment}`);
    this.name = "SentryTestError";
  }
}

/**
 * Local dev: always throws. Previews and production: 404 unless the request
 * carries that environment's CRON_SECRET bearer, so the public can't fill the
 * Sentry quota from a shared link.
 */
export function GET(request: Request): Response {
  const environment = sentryEnvironment(process.env.VERCEL_ENV);
  if (environment !== "development" && !hasCronSecret(request)) return new Response(null, { status: 404 });
  throw new SentryTestError(environment);
}
