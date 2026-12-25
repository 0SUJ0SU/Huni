import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { requestIp } from "@/server/auth/request-ip";
import { lookupMember } from "@/server/auth/session";
import { joinPath } from "@/server/auth/paths";
import { lookupInvite } from "@/server/invites/functions";
import { JOIN_COOKIE, readJoinCookie } from "@/server/invites/join-cookie";

/**
 * From "/", after signing up or in with a code kept in `huni_join`. Someone
 * with no place yet keeps the cookie until they join, so a second tab or a
 * later visit comes back here too. For anyone else, or a code that stopped
 * working, it's used once. Otherwise "/" would never open their home again.
 */
export async function GET(): Promise<never> {
  const jar = await cookies();
  const code = readJoinCookie(jar.get(JOIN_COOKIE)?.value);
  if (!code) redirect("/");
  const h = await headers();
  const lookup = await lookupMember(h);
  const keep = lookup.status === "no-membership" && (await lookupInvite(code, { ip: requestIp(h), userId: lookup.userId })).status === "valid";
  if (!keep) jar.delete(JOIN_COOKIE);
  redirect(joinPath(code));
}
