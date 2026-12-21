/**
 * Sentry options shared by client, server and edge. No Node APIs here, since
 * the client and edge bundles import it too.
 */
import type { ErrorEvent } from "@sentry/nextjs";

export type SentryEnvironment = "production" | "preview" | "development";

/** Vercel's VERCEL_ENV, or development everywhere else (local, CI). */
export function sentryEnvironment(vercelEnv: string | undefined): SentryEnvironment {
  return vercelEnv === "production" || vercelEnv === "preview" ? vercelEnv : "development";
}

/** Baked into every bundle at build time by next.config.ts. */
export const sentryRuntime = {
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
  environment: sentryEnvironment(process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT),
  release: process.env.NEXT_PUBLIC_SENTRY_RELEASE || undefined,
};

/** Keys whose values are personal data wherever they appear in an event. */
const PERSONAL_KEYS = new Set([
  "email",
  "name",
  "firstname",
  "lastname",
  "fullname",
  "username",
  "displayname",
  "phone",
  "phonenumber",
  "address",
  "password",
  "token",
  "cookie",
  "cookies",
  "authorization",
  "ip_address",
]);

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Indonesian numbers as people type or store them: +62, 62 or 0, then 8 to 12
// more digits, spaces, dots or dashes allowed. Not inside a longer word or id.
const PHONE = /(?<![\w+])(?:\+62|62|0)[\s.-]?[1-9](?:[\s.-]?\d){7,11}(?!\w)/g;
const REDACTED = "[redacted]";

function isPersonalKey(key: string): boolean {
  const lower = key.toLowerCase();
  const bare = lower.replace(/[-_\s]/g, "");
  // Emergency contacts in every shape: emergencyName, emergency_phone, emergencyRelation...
  return PERSONAL_KEYS.has(lower) || PERSONAL_KEYS.has(bare) || bare.startsWith("emergency");
}

/** Replaces email addresses and phone numbers in a string. */
export function scrubText(text: string): string {
  return text.replace(EMAIL, REDACTED).replace(PHONE, REDACTED);
}

/**
 * Deep copy with emails and phone numbers removed from strings and, unless
 * `keys` is false, personal keys redacted.
 */
export function scrubValue(value: unknown, { keys = true } = {}, depth = 0): unknown {
  if (depth > 8) return REDACTED;
  if (typeof value === "string") return scrubText(value);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, { keys }, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = keys && isPersonalKey(key) ? REDACTED : scrubValue(item, { keys }, depth + 1);
    }
    return out;
  }
  return value;
}

/**
 * beforeSend: no personal data leaves the app. Drops the user and the
 * request's cookies, headers and body. Scrubs emails, phone numbers, and
 * name, phone and emergency contact keys from the message, exception values,
 * breadcrumbs and extra, and emails and phone numbers from contexts.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const scrubbed = { ...event };
  // No user at all: role, is_demo and a hashed org id go in as tags instead.
  delete scrubbed.user;
  if (event.request) {
    scrubbed.request = {
      method: event.request.method,
      url: event.request.url ? scrubText(event.request.url) : undefined,
    };
  }
  if (event.message) scrubbed.message = scrubText(event.message);
  if (event.exception?.values) {
    scrubbed.exception = {
      ...event.exception,
      values: event.exception.values.map((ex) => ({ ...ex, value: ex.value ? scrubText(ex.value) : ex.value })),
    };
  }
  if (event.breadcrumbs) {
    scrubbed.breadcrumbs = event.breadcrumbs.map((crumb) => ({
      ...crumb,
      message: crumb.message ? scrubText(crumb.message) : crumb.message,
      data: crumb.data ? (scrubValue(crumb.data) as typeof crumb.data) : crumb.data,
    }));
  }
  if (event.extra) scrubbed.extra = scrubValue(event.extra) as typeof event.extra;
  // Contexts are the SDK's own (os.name, browser.name, runtime.name): text only, keys kept.
  if (event.contexts) scrubbed.contexts = scrubValue(event.contexts, { keys: false }) as typeof event.contexts;
  return scrubbed;
}

/** Options every runtime passes to Sentry.init. */
export const sharedSentryOptions = {
  ...sentryRuntime,
  enabled: Boolean(sentryRuntime.dsn),
  sendDefaultPii: false,
  // Errors are always on. Traces are sampled low to stay inside the free quota.
  tracesSampleRate: 0.1,
  beforeSend: scrubEvent,
} as const;
