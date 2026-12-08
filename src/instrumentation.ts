import * as Sentry from "@sentry/nextjs";
import { sharedSentryOptions } from "./lib/sentry/options";

export function register(): void {
  if (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge") {
    Sentry.init(sharedSentryOptions);
  }
}

/** Reports errors thrown in server components, route handlers and server actions. */
export const onRequestError = Sentry.captureRequestError;
