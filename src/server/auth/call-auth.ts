import "server-only";
import { parseSetCookieHeader, toCookieOptions } from "better-auth/cookies";
import { cookies, headers as requestHeaders } from "next/headers";
import { auth, ensureAuthReady } from "./better-auth";

export type AuthCall<T> = { ok: true; data: T } | { ok: false; status: number; code: string };

/** Request headers the auth endpoints use: cookies, the caller's IP for rate limits, and Origin for the origin check. */
const FORWARDED = ["cookie", "user-agent", "origin", "referer", "x-forwarded-for", "x-real-ip", "x-vercel-forwarded-for", "accept-language"];

/** The site's origin from the request: Vercel and local dev both send host, and proto is https unless on localhost. */
export function originFrom(h: Headers): string {
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) throw new Error("The request has no host");
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Calls one of Better Auth's own endpoints from a server action, through its
 * HTTP handler rather than auth.api, so the auth screens get everything a
 * browser request gets: rate limits, the origin check and the hooks. Cookies
 * it sets (the session, Google's state) are copied onto the action's own
 * response, as nextCookies() does for direct calls, which it skips here.
 */
export async function callAuth<T>(path: `/${string}`, body: Record<string, unknown>): Promise<AuthCall<T>> {
  await ensureAuthReady();
  const incoming = await requestHeaders();
  const origin = originFrom(incoming);
  const forwarded = new Headers({ "content-type": "application/json" });
  for (const name of FORWARDED) {
    const value = incoming.get(name);
    if (value) forwarded.set(name, value);
  }
  if (!forwarded.has("origin")) forwarded.set("origin", origin);
  const response = await auth.handler(
    new Request(`${origin}/api/auth${path}`, { method: "POST", headers: forwarded, body: JSON.stringify(body) }),
  );
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) {
    const jar = await cookies();
    for (const [name, cookie] of parseSetCookieHeader(setCookie)) {
      if (name) jar.set(name, cookie.value, toCookieOptions(cookie));
    }
  }
  const data = (await response.json().catch(() => null)) as (T & { code?: string }) | null;
  if (response.ok) return { ok: true, data: data as T };
  return { ok: false, status: response.status, code: data?.code ?? (response.status === 429 ? "TOO_MANY_REQUESTS" : "UNKNOWN") };
}
