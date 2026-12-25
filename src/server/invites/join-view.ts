import "server-only";
import { eq } from "drizzle-orm";
import type { RefusalData } from "@/i18n/refusal";
import { normalizeInviteCode } from "@/lib/invite-code";
import { auth } from "../auth/better-auth";
import { currentSession } from "../auth/current-session";
import { liveMemberships, type MembershipRow } from "../auth/member-standing";
import { inviteCode, kos, memberProfile } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { refusalData } from "../refusal-data";
import { type InviteLookup, lookupInvite } from "./functions";
import { codeRefusal, joinRefusal } from "./redeem";

export type JoinCard = Omit<Extract<InviteLookup, { status: "valid" }>, "status">;

/** What the Join page shows for a code: the "You're joining" card, or why not. */
export type JoinView =
  | { status: "card"; code: string; card: JoinCard }
  /** `homeOrgId` is the place "Go to Home" opens, for someone already in it. */
  | { status: "refused"; code: string; refusal: RefusalData; homeOrgId: string | null };

/** Who's looking: nobody signed in, a demo user (who can't join), or a person. */
export type Joiner = { userId: string; isDemo: boolean } | null;

export async function joinerOfRequest(): Promise<Joiner> {
  const session = await currentSession();
  if (!session) return null;
  return { userId: session.user.id, isDemo: (session.user as { isDemo?: boolean | null }).isDemo === true };
}

/**
 * Looks a code up for the Join page. For a signed-in person it also tries the
 * join and rolls it back, so "already a member" and "Room 7B is full" show
 * before they fill anything in.
 */
export async function joinView(typed: string, joiner: Joiner, ip: string): Promise<JoinView> {
  const code = normalizeInviteCode(typed);
  try {
    const { status, ...lookup } = await lookupInvite(code, { ip, userId: joiner?.userId ?? null });
    const person = joiner && !joiner.isDemo ? joiner : null;
    if (status === "valid") {
      const card = lookup as JoinCard;
      const refused = person ? await joinRefusal(code, person.userId, card) : null;
      if (!refused) return { status: "card", code, card };
      return refusedView(code, { code: refused.code, params: refused.params }, person!.userId);
    }
    // Someone who has joined often opens their old link again. They're told they're in, not that the code is used.
    const place = person && "ownerName" in lookup ? await placeOfCode(person.userId, code) : null;
    if (place) {
      return { status: "refused", code, refusal: { code: "already-member", params: { kos: place.kosName, role: place.role } }, homeOrgId: place.orgId };
    }
    const owner: RefusalData["params"] = "ownerName" in lookup && lookup.ownerName ? { owner: lookup.ownerName } : {};
    return { status: "refused", code, refusal: { code: codeRefusal(status), params: owner }, homeOrgId: null };
  } catch (error) {
    return { status: "refused", code, refusal: refusalData(error, "join"), homeOrgId: null };
  }
}

/** A refused join, with the place to open when it's refused because they already live or work there. */
export async function refusedView(code: string, refusal: RefusalData, userId: string): Promise<Extract<JoinView, { status: "refused" }>> {
  const inside = refusal.code === "already-member" || refusal.code === "already-living-here";
  const place = inside ? await placeOfCode(userId, code) : null;
  return { status: "refused", code, refusal, homeOrgId: place?.orgId ?? null };
}

async function membershipsOf(userId: string): Promise<MembershipRow[]> {
  const ctx = await auth.$context;
  return ctx.adapter.findMany<MembershipRow>({ model: "member", where: [{ field: "userId", value: userId }] });
}

/** The place this code is from, if they're in it. RLS shows a code only inside its own org, so each org is asked. */
async function placeOfCode(userId: string, code: string): Promise<{ orgId: string; role: string; kosName: string } | null> {
  const live = await liveMemberships(userId, await membershipsOf(userId));
  const found = await Promise.all(
    live.map((m) =>
      withOrg({ orgId: m.organizationId, userId }, async (tx) => {
        const [row] = await tx.select({ kosName: kos.name }).from(inviteCode).innerJoin(kos, eq(kos.id, inviteCode.kosId)).where(eq(inviteCode.code, code));
        return row ? { orgId: m.organizationId, role: m.role, kosName: row.kosName } : null;
      }),
    ),
  );
  return found.find((place) => place !== null) ?? null;
}

/** The phone this person gave in another place, to fill in for them. */
export async function knownPhone(userId: string): Promise<string | null> {
  const phones = await Promise.all(
    (await membershipsOf(userId)).map((m) =>
      withOrg({ orgId: m.organizationId, userId }, async (tx) => {
        const [row] = await tx.select({ phone: memberProfile.phone }).from(memberProfile).where(eq(memberProfile.memberId, m.id));
        return row?.phone ?? null;
      }),
    ),
  );
  return phones.find((phone) => phone !== null) ?? null;
}
