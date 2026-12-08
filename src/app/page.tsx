import { redirect } from "next/navigation";
import { landingForRequest } from "@/server/auth/landing";
import { nextWithin, withNext } from "@/server/auth/next-path";
import { SIGN_IN_PATH } from "@/server/auth/paths";

/**
 * "/" sends everyone where they belong: sign-in when signed out, else their
 * home (spec section 10, Role routing). After sign-in, `?next=` opens the page
 * that was asked for instead, if it's under the home they landed on; signed
 * out, it stays on the way to sign-in.
 */
export default async function RootPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const [home, { next }] = await Promise.all([landingForRequest(), searchParams]);
  if (home === SIGN_IN_PATH) redirect(withNext(SIGN_IN_PATH, next));
  redirect(nextWithin(next, home) ?? home);
}
