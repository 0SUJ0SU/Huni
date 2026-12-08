import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The `huni_demo` cookie (spec section 11): which demo org this browser owns.
 * Separate from the session cookie, so it survives signing out. Signed with
 * the auth secret; the value is `<orgId>.<expiresAtMs>.<signature>`.
 */
export const DEMO_COOKIE = "huni_demo";

export type DemoCookie = { name: string; value: string; expires: Date; httpOnly: true; secure: boolean; sameSite: "lax"; path: "/" };

function secretOrThrow(secret: string | undefined): string {
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be set to sign the demo cookie");
  return secret;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", `huni-demo-cookie:${secret}`).update(payload).digest("base64url");
}

export function demoCookieValue(orgId: string, expiresAt: Date, secret = process.env.BETTER_AUTH_SECRET): string {
  const payload = `${orgId}.${expiresAt.getTime()}`;
  return `${payload}.${sign(payload, secretOrThrow(secret))}`;
}

/** The cookie to set: expires with the demo. Secure whenever the site is on https. */
export function demoCookie(orgId: string, expiresAt: Date, secret = process.env.BETTER_AUTH_SECRET): DemoCookie {
  return {
    name: DEMO_COOKIE,
    value: demoCookieValue(orgId, expiresAt, secret),
    expires: expiresAt,
    httpOnly: true,
    secure: process.env.BETTER_AUTH_URL?.startsWith("https://") ?? process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  };
}

export type DemoCookieCheck =
  | { status: "valid"; orgId: string; expiresAt: Date }
  | { status: "missing" }
  /** Bad format or bad signature: tampered with, or signed with another secret. */
  | { status: "invalid" }
  | { status: "expired"; orgId: string };

/**
 * Checks format, signature and expiry. Says nothing about the org itself:
 * launch.ts also checks it exists, is a demo and hasn't expired in the database.
 */
export function readDemoCookie(
  value: string | undefined | null,
  now: Date = new Date(),
  secret = process.env.BETTER_AUTH_SECRET,
): DemoCookieCheck {
  if (!value) return { status: "missing" };
  const parts = value.split(".");
  if (parts.length !== 3) return { status: "invalid" };
  const [orgId, expiresMs, signature] = parts as [string, string, string];
  if (!/^[A-Za-z0-9]{1,64}$/.test(orgId) || !/^\d{1,16}$/.test(expiresMs)) return { status: "invalid" };

  const expected = Buffer.from(sign(`${orgId}.${expiresMs}`, secretOrThrow(secret)));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { status: "invalid" };

  const expiresAt = new Date(Number(expiresMs));
  if (expiresAt.getTime() <= now.getTime()) return { status: "expired", orgId };
  return { status: "valid", orgId, expiresAt };
}

/** Reads `huni_demo` from a Cookie header. */
export function demoCookieFromHeaders(headers: Headers): string | undefined {
  const cookie = headers.get("cookie");
  if (!cookie) return undefined;
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === DEMO_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}
