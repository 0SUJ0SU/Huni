import "server-only";
import { cookies, headers } from "next/headers";
import { DEMO_LIFETIME_MS } from "../demo/clone";
import { DEMO_COOKIE, readDemoCookie } from "../demo/cookie";
import { demoOrgStatus } from "../demo/launch";
import { CHOOSE_PLACE_PATH, DEMO_ENDED_PATH, SIGN_IN_PATH, START_PATH } from "./paths";
import { lookupMember, type MemberLookup, memberHome } from "./session";

/** Where a person in this state belongs: their role's home (or "Set up your kos" to finish setup), onboarding, the chooser, "Demo ended" or sign-in. */
export function landingPath(result: MemberLookup): string {
  switch (result.status) {
    case "signed-out":
      return SIGN_IN_PATH;
    case "no-membership":
      return START_PATH;
    case "choose-place":
      return CHOOSE_PLACE_PATH;
    case "demo-ended":
      return DEMO_ENDED_PATH;
    case "member":
      return memberHome(result.actor);
  }
}

export async function landingForRequest(): Promise<string> {
  return landingPath(await lookupMember(await headers()));
}

export type BrowserDemo = { status: "none" } | { status: "open"; startedAt: Date } | { status: "ended" };

/**
 * The demo this browser has open, from the `huni_demo` cookie, for the
 * sign-in page's "Continue your demo" variant. A tampered cookie counts as none.
 */
export async function browserDemo(): Promise<BrowserDemo> {
  const check = readDemoCookie((await cookies()).get(DEMO_COOKIE)?.value);
  if (check.status === "expired") return { status: "ended" };
  if (check.status !== "valid") return { status: "none" };
  const status = await demoOrgStatus(check.orgId);
  if (status === "live") return { status: "open", startedAt: new Date(check.expiresAt.getTime() - DEMO_LIFETIME_MS) };
  return status === "not-a-demo" ? { status: "none" } : { status: "ended" };
}
