import * as Sentry from "@sentry/nextjs";
import { sharedSentryOptions } from "./lib/sentry/options";

// No Session Replay integration: it would use up the free quota (spec section 12).
Sentry.init(sharedSentryOptions);

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
