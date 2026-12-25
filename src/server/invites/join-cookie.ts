import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { INVITE_CODE_REGEX } from "@/lib/invite-code";

/**
 * `huni_join`: the invite code of someone who has to sign up or sign in before
 * they can join. "/" reads it and opens the Join page again. Signed with the
 * auth secret, as `<code>.<expiresAtMs>.<signature>`.
 */
export const JOIN_COOKIE = "huni_join";

/**
 * Codes last 7 days, and the lookup never says when one was made, so this is
 * the longest a code can still have. The Join page looks the code up again.
 */
export const JOIN_COOKIE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

function sign(payload: string, secret: string | undefined): string {
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be set to sign the join cookie");
  return createHmac("sha256", `huni-join-cookie:${secret}`).update(payload).digest("base64url");
}

export function joinCookieValue(code: string, expiresAt: Date, secret = process.env.BETTER_AUTH_SECRET): string {
  const payload = `${code}.${expiresAt.getTime()}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function joinCookie(code: string, now: Date = new Date(), secret = process.env.BETTER_AUTH_SECRET) {
  const expires = new Date(now.getTime() + JOIN_COOKIE_LIFETIME_MS);
  return {
    name: JOIN_COOKIE,
    value: joinCookieValue(code, expires, secret),
    expires,
    httpOnly: true,
    secure: process.env.BETTER_AUTH_URL?.startsWith("https://") ?? process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };
}

/** The code, or null when the cookie is missing, tampered with or past its time. */
export function readJoinCookie(value: string | undefined, now: Date = new Date(), secret = process.env.BETTER_AUTH_SECRET): string | null {
  const [code, expiresMs, signature, extra] = value?.split(".") ?? [];
  if (!code || !expiresMs || !signature || extra !== undefined) return null;
  if (!INVITE_CODE_REGEX.test(code) || !/^\d{1,16}$/.test(expiresMs)) return null;
  const expected = Buffer.from(sign(`${code}.${expiresMs}`, secret));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return Number(expiresMs) > now.getTime() ? code : null;
}
