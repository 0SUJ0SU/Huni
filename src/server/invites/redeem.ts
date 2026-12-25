import "server-only";
import * as Sentry from "@sentry/nextjs";
import { and, eq } from "drizzle-orm";
import { type IsoDate, maxDate } from "@/lib/dates";
import { parsePhone } from "@/lib/phone";
import { auth, currentAuthAdapter, ensureAuthReady, inBetterAuthTransaction } from "../auth/better-auth";
import { tenantStays } from "../auth/member-standing";
import { ROLE_HOME } from "../auth/paths";
import { switchOrg } from "../auth/session";
import { tenantStanding } from "../auth/standing";
import { violatedConstraint } from "../db/errors";
import { caretakerAssignment, inviteCode, memberProfile, occupancy, tenancy, tenancyRent } from "../db/schema/huni";
import { type OrgTx, setOrgContext, withoutOrg } from "../db/with-org";
import { type RefusalParams, Refused } from "../errors";
import { invalid } from "../input";
import { loadKos } from "../kos/load";
import { notify } from "../notifications/notify";
import { roomPrice } from "../rooms/price";
import { occupantsFrom } from "../rooms/rent-change";
import { claimInvite, type InviteKind, type InviteLookup, lookupInvite } from "./functions";
import { lockRoom, stayToJoin } from "./invites";

export type Redeemed = { orgId: string; memberId: string; role: InviteKind; home: string };

type Claimed = Extract<Awaited<ReturnType<typeof claimInvite>>, { status: "claimed" }>;

/** `not_found` → `code-not-found`, and so on. */
export const codeRefusal = (status: string) => `code-${status.replace("_", "-")}`;

/**
 * Joins the signed-in user to the org a code belongs to, with their phone.
 * Everything from the claim to the owner's Update is one transaction, Better
 * Auth's member row included, so a failure anywhere leaves the code open and
 * nothing written. Then the active org switches to the new place.
 *
 * The lookup runs first, so redeeming counts toward the Join page's rate limit
 * and can't be used to try codes past it.
 */
export async function redeemInvite(headers: Headers, input: { code: string; phone: string; ip: string }, now = new Date()): Promise<Redeemed> {
  await ensureAuthReady();
  const session = await auth.api.getSession({ headers });
  if (!session) throw new Refused("signed-out");
  if ((session.user as { isDemo?: boolean | null }).isDemo === true) throw new Refused("demo-user");
  const userId = session.user.id;
  const phone = parsePhone(input.phone);
  if (!phone) throw invalid("phone");

  const lookup = await lookupInvite(input.code, { ip: input.ip, userId });
  if (lookup.status !== "valid") {
    const ownerName = "ownerName" in lookup ? lookup.ownerName : null;
    throw new Refused(codeRefusal(lookup.status), ownerName ? { owner: ownerName } : {});
  }

  let joined: Awaited<ReturnType<typeof join>>;
  try {
    joined = await withoutOrg({ userId }, (tx) => join(tx, input.code, userId, phone, now));
  } catch (error) {
    const refused = refusalFor(error) ?? error;
    throw refused instanceof Refused ? named(refused, lookup) : refused;
  }
  await joined.afterCommit();

  const switched = await switchOrg(headers, joined.orgId);
  // The join is saved either way. The person can still pick the place from the chooser.
  if (!switched.ok) Sentry.captureException(new Error(`Joined, but switching org failed: ${switched.reason}`), { tags: { area: "join" } });
  return { orgId: joined.orgId, memberId: joined.memberId, role: joined.role, home: ROLE_HOME[joined.role] };
}

class RolledBack extends Error {}

/**
 * Why this person couldn't join with a code that looks valid, or null if they
 * could. Runs the whole join and rolls it back, so the Join page and the join
 * itself never disagree.
 */
export async function joinRefusal(code: string, userId: string, card: JoinNames, now = new Date()): Promise<Refused | null> {
  await ensureAuthReady();
  try {
    await withoutOrg({ userId }, async (tx) => {
      await join(tx, code, userId, null, now);
      throw new RolledBack();
    });
    return null;
  } catch (error) {
    if (error instanceof RolledBack) return null;
    const refused = refusalFor(error) ?? error;
    if (refused instanceof Refused) return named(refused, card);
    throw refused;
  }
}

/** The names on the card that a refusal's message may need. */
type JoinNames = Pick<Extract<InviteLookup, { status: "valid" }>, "kind" | "kosName" | "roomName" | "ownerName">;

/**
 * A refusal with the names its message needs, from the card the person is
 * looking at. A race is caught where they aren't known.
 */
function named(refused: Refused, card: JoinNames): Refused {
  const params: RefusalParams =
    refused.code === "already-member" ? { kos: card.kosName, role: card.kind, ...refused.params } : { ...refused.params };
  if (refused.code === "room-full" && card.roomName) params.room ??= card.roomName;
  if (card.ownerName) params.owner ||= card.ownerName;
  return new Refused(refused.code, params);
}

/**
 * Constraint errors that can only come from a race with another join or move,
 * as the refusal people would have got a moment earlier. Deferred triggers
 * raise them at commit.
 */
function refusalFor(error: unknown): Refused | null {
  switch (violatedConstraint(error)) {
    case "tenancy_max_occupants":
      return new Refused("room-full");
    case "occupancy_member_no_overlap":
      return new Refused("stay-overlaps");
    case "member_organization_id_user_id_unique":
      return new Refused("already-member");
    default:
      return null;
  }
}

async function join(tx: OrgTx, code: string, userId: string, phone: string | null, now: Date) {
  const claim = await claimInvite(tx, code, userId);
  if (claim.status !== "claimed") throw new Refused(codeRefusal(claim.status));
  // The only org this transaction may enter: the one the claim returned.
  await setOrgContext(tx, claim.orgId);
  const kosRow = await loadKos(tx, claim.kosId);

  const { result: memberId, afterCommit } = await inBetterAuthTransaction(tx, () => memberFor(tx, claim, userId, kosRow.name, now));
  await tx.update(memberProfile).set({ phone }).where(eq(memberProfile.memberId, memberId));

  if (claim.kind === "tenant") {
    const roomId = await moveIn(tx, claim, memberId);
    await notify(tx, claim.orgId, [{ kind: "tenant.joined", memberId: claim.ownerMemberId, kosId: claim.kosId, params: { memberId, roomId } }]);
  } else {
    await tx.insert(caretakerAssignment).values({ orgId: claim.orgId, memberId, kosId: claim.kosId }).onConflictDoNothing();
    await notify(tx, claim.orgId, [{ kind: "caretaker.joined", memberId: claim.ownerMemberId, kosId: claim.kosId, params: { memberId } }]);
  }
  await tx.update(inviteCode).set({ usedByMemberId: memberId }).where(eq(inviteCode.id, claim.codeId));
  return { orgId: claim.orgId, memberId, role: claim.kind, afterCommit };
}

/**
 * The member row to join with. A new one goes through Better Auth's server-only
 * API. A former tenant with a tenant code, or a caretaker with a caretaker code
 * for another kos, keeps their row. A removed caretaker gets theirs back.
 * Anyone else already in the org is refused.
 */
async function memberFor(tx: OrgTx, claim: Claimed, userId: string, kosName: string, now: Date): Promise<string> {
  const adapter = await currentAuthAdapter();
  const existing = await adapter.findOne<{ id: string; role: string }>({
    model: "member",
    where: [
      { field: "userId", value: userId },
      { field: "organizationId", value: claim.orgId },
    ],
  });
  if (!existing) {
    const added = await auth.api.addMember({ body: { userId, role: claim.kind, organizationId: claim.orgId } });
    if (!added) throw new Error("addMember returned nothing");
    return added.id;
  }

  if (claim.kind === "tenant" && existing.role === "tenant") {
    const stays = await tenantStays(tx, existing.id);
    const standing = tenantStanding(stays, now);
    if (standing && standing.state !== "former") {
      const stay = stays.find((s) => s.tenancyId === standing.tenancyId);
      throw new Refused("already-living-here", { room: stay?.roomName ?? "", owner: await ownerName(tx, claim.ownerMemberId) });
    }
    return existing.id;
  }

  if (claim.kind === "caretaker" && existing.role === "caretaker") {
    const [profile] = await tx.select({ removedAt: memberProfile.removedAt }).from(memberProfile).where(eq(memberProfile.memberId, existing.id));
    if (profile?.removedAt) {
      await tx.update(memberProfile).set({ removedAt: null }).where(eq(memberProfile.memberId, existing.id));
      return existing.id;
    }
    const [assigned] = await tx
      .select({ id: caretakerAssignment.id })
      .from(caretakerAssignment)
      .where(and(eq(caretakerAssignment.memberId, existing.id), eq(caretakerAssignment.kosId, claim.kosId)));
    if (!assigned) return existing.id;
  }

  throw new Refused("already-member", { kos: kosName, role: existing.role });
}

async function ownerName(tx: OrgTx, ownerMemberId: string): Promise<string> {
  const [row] = await tx.select({ name: memberProfile.displayName }).from(memberProfile).where(eq(memberProfile.memberId, ownerMemberId));
  return row?.name ?? "";
}

/**
 * Puts the tenant in the code's room from its move-in date. They join the stay
 * that's open or upcoming on that date, from its first day if that's later, or
 * start a new stay at the room's price. Returns the room.
 */
async function moveIn(tx: OrgTx, claim: Claimed, memberId: string): Promise<string> {
  const target = await lockRoom(tx, claim.roomId!);
  const moveInOn: IsoDate = claim.moveInOn!;
  const stay = await stayToJoin(tx, target.id, moveInOn);

  if (stay) {
    const living = new Set((await occupantsFrom(tx, [stay.id], moveInOn)).map((o) => o.memberId)).size;
    if (living >= target.maxOccupants) throw new Refused("room-full", { roomId: target.id, room: target.name });
    await tx.insert(occupancy).values({
      orgId: claim.orgId,
      roomId: target.id,
      tenancyId: stay.id,
      memberId,
      startsOn: maxDate(moveInOn, stay.startsOn),
      endsOn: stay.endsOn,
    });
    return target.id;
  }

  const [code] = await tx.select({ createdBy: inviteCode.createdBy }).from(inviteCode).where(eq(inviteCode.id, claim.codeId));
  const [created] = await tx
    .insert(tenancy)
    .values({ orgId: claim.orgId, roomId: target.id, startsOn: moveInOn })
    .returning({ id: tenancy.id });
  await tx.insert(tenancyRent).values({
    orgId: claim.orgId,
    tenancyId: created!.id,
    fromDate: moveInOn,
    amount: roomPrice(target, target),
    reason: "start",
    createdBy: code!.createdBy,
  });
  await tx.insert(occupancy).values({ orgId: claim.orgId, roomId: target.id, tenancyId: created!.id, memberId, startsOn: moveInOn });
  return target.id;
}
