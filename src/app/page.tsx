import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { landingPath } from "@/server/auth/landing";
import { nextWithin, withNext } from "@/server/auth/next-path";
import { JOIN_RESUME_PATH, SIGN_IN_PATH } from "@/server/auth/paths";
import { lookupMember } from "@/server/auth/session";
import { JOIN_COOKIE, readJoinCookie } from "@/server/invites/join-cookie";

/**
 * "/" sends everyone where they belong: sign-in when signed out, else their
 * home. After sign-in, `?next=` opens the page that was asked for instead, if
 * it's under the home they landed on. Signed out, it stays on the way to
 * sign-in. Someone who signed up or in to join with a code goes back to the
 * Join page before anything else.
 */
export default async function RootPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const [lookup, { next }, jar] = await Promise.all([headers().then(lookupMember), searchParams, cookies()]);
  const home = landingPath(lookup);
  const signedInToJoin = lookup.status === "no-membership" || lookup.status === "choose-place" || (lookup.status === "member" && !lookup.actor.isDemo);
  if (signedInToJoin && readJoinCookie(jar.get(JOIN_COOKIE)?.value)) redirect(JOIN_RESUME_PATH);
  if (home === SIGN_IN_PATH) redirect(withNext(SIGN_IN_PATH, next));
  redirect(nextWithin(next, home) ?? home);
}
