import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * `huni_pending`: what "Check your email" is waiting for (spec section 10).
 * Signed with the auth secret and httpOnly, so the page can only ask about the
 * account this browser just signed up with or asked a reset for. `userId` is
 * Better Auth's id for a new sign-up; a sign-up for an email that already
 * exists gets a made-up id, so it never reads as confirmed and nothing leaks.
 */
export const PENDING_COOKIE = "huni_pending";

/** "Send it again" waits this long between sends. */
export const RESEND_AFTER_MS = 60_000;

/** The links in both emails work for an hour (Better Auth's default), and so does the cookie. */
export const PENDING_LIFETIME_MS = 60 * 60 * 1000;

export type Pending = { kind: "verify" | "reset"; email: string; userId?: string; sentAt: number };

function secretOrThrow(secret: string | undefined): string {
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be set to sign the pending email cookie");
  return secret;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", `huni-pending-email:${secret}`).update(payload).digest("base64url");
}

export function pendingCookieValue(pending: Pending, secret = process.env.BETTER_AUTH_SECRET): string {
  const payload = Buffer.from(JSON.stringify(pending)).toString("base64url");
  return `${payload}.${sign(payload, secretOrThrow(secret))}`;
}

/** The pending email, or null when missing, tampered with or older than an hour. */
export function readPending(value: string | undefined, now = Date.now(), secret = process.env.BETTER_AUTH_SECRET): Pending | null {
  if (!value) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload, secretOrThrow(secret)));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!isPending(data)) return null;
  if (now - data.sentAt > PENDING_LIFETIME_MS || data.sentAt > now + 60_000) return null;
  return data;
}

function isPending(data: unknown): data is Pending {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    (d.kind === "verify" || d.kind === "reset") &&
    typeof d.email === "string" &&
    typeof d.sentAt === "number" &&
    (d.userId === undefined || typeof d.userId === "string")
  );
}

/** Milliseconds until "Send it again" is allowed; 0 when it is. */
export function resendWait(pending: Pending, now = Date.now()): number {
  return Math.max(0, pending.sentAt + RESEND_AFTER_MS - now);
}

export function pendingCookie(pending: Pending, secret = process.env.BETTER_AUTH_SECRET) {
  return {
    name: PENDING_COOKIE,
    value: pendingCookieValue(pending, secret),
    httpOnly: true,
    secure: process.env.BETTER_AUTH_URL?.startsWith("https://") ?? process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: PENDING_LIFETIME_MS / 1000,
  };
}

/** Only Gmail addresses get "Open Gmail". */
export function isGmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").at(-1);
  return domain === "gmail.com" || domain === "googlemail.com";
}
