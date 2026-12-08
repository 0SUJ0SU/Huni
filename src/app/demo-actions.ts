"use server";

import * as Sentry from "@sentry/nextjs";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { callAuth } from "@/server/auth/call-auth";
import { currentSession } from "@/server/auth/current-session";
import { NEXT_PARAM, nextWithin } from "@/server/auth/next-path";
import { ROLE_HOME } from "@/server/auth/paths";
import { requestIp } from "@/server/auth/request-ip";
import { isRole, type Role } from "@/server/auth/roles";
import { lookupMember, signInDemoUser } from "@/server/auth/session";
import { DEMO_COOKIE } from "@/server/demo/cookie";
import { demoUserFor, launchDemo } from "@/server/demo/launch";

/**
 * The demo's server actions (spec section 11): "Try the demo" and "Continue
 * your demo" rows, "Start a fresh demo", and Account's "See this demo as".
 * Each ends signed in as a demo user on that role's home (demo users never
 * need setup or the chooser, so there's no stop at "/" on the way).
 */

export type DemoErrorKey = "rateLimited" | "demoCap" | "generic";
/** `role` is the row the error belongs to, so its "Try again" asks for the same one. */
export type DemoState = { error?: DemoErrorKey; role?: Role };

/** Ends any session this browser has (a demo user switching roles, or one whose demo ended), then signs in as `userId`. */
async function signInAs(userId: string): Promise<void> {
  if (await currentSession()) await callAuth("/sign-out", {});
  await signInDemoUser(userId);
}

/**
 * Opens this browser's demo as `role`, or a new copy: reuses the org in a
 * valid `huni_demo` cookie, else clones (rate limits apply). `fresh` always
 * clones. The cookie and session change only once a copy is ready, so a
 * refused launch leaves the browser's demo as it was.
 */
async function openDemo(role: Role, fresh: boolean): Promise<DemoState | null> {
  const jar = await cookies();
  try {
    const result = await launchDemo({ role, cookie: jar.get(DEMO_COOKIE)?.value, ip: requestIp(await headers()), fresh });
    if (result.status !== "ready") {
      if (result.clearCookie) jar.delete(DEMO_COOKIE);
      return { error: result.status === "rate-limited" ? "rateLimited" : "demoCap", role };
    }
    if (result.cookie) jar.set(result.cookie);
    await signInAs(result.userId);
    return null;
  } catch (error) {
    Sentry.captureException(error, { tags: { area: "demo" } });
    return { error: "generic", role };
  }
}

/** A "Try the demo" or "Continue your demo" row (sign-in and "Demo ended"). `next` is kept, as for any sign-in. */
export async function tryDemo(_: DemoState, form: FormData): Promise<DemoState> {
  const role = form.get("role");
  if (!isRole(role)) return { error: "generic" };
  const failed = await openDemo(role, false);
  if (failed) return failed;
  redirect(nextWithin(form.get(NEXT_PARAM), ROLE_HOME[role]) ?? ROLE_HOME[role]);
}

/**
 * "Start a fresh demo": a new copy, signed in as the role in use (from
 * Account), or as the tenant (from sign-in). The old copy is left for cleanup
 * and its cookie replaced, so this browser can't reach it again.
 */
export async function startFreshDemo(): Promise<DemoState> {
  const lookup = await lookupMember(await headers());
  const role: Role = lookup.status === "member" && lookup.actor.isDemo ? lookup.actor.role : "tenant";
  const failed = await openDemo(role, true);
  if (failed) return failed;
  redirect(ROLE_HOME[role]);
}

/** "See this demo as" (Account, demo users only): one of the other two users of the same demo org. */
export async function seeDemoAs(_: DemoState, form: FormData): Promise<DemoState> {
  const lookup = await lookupMember(await headers());
  if (lookup.status !== "member" || !lookup.actor.isDemo) redirect("/");
  const { actor } = lookup;
  const role = form.get("role");
  if (!isRole(role) || role === actor.role) return { error: "generic" };
  try {
    const userId = await demoUserFor(actor.orgId, role);
    if (!userId) throw new Error(`Demo org ${actor.orgId} has no ${role}`);
    await signInAs(userId);
  } catch (error) {
    Sentry.captureException(error, { tags: { area: "demo" } });
    return { error: "generic", role };
  }
  redirect(ROLE_HOME[role]);
}
