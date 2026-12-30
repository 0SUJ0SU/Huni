import { and, eq, gt, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { addDays, type IsoDate } from "@/lib/dates";
import { isViolation } from "../db/errors";
import { inviteCode, moveRequest, occupancy, room, tenancy, tenancyRent } from "../db/schema/huni";
import type { OrgTx } from "../db/with-org";
import { NotFound, Refused } from "../errors";
import { openCode } from "../invites/open-codes";
import { lockRoom } from "../invites/invites";
import { notify } from "../notifications/notify";
import { roomPrice } from "../rooms/price";
import { staysReachedFrom } from "../rooms/rent-change";

export type OccupancyRow = typeof occupancy.$inferSelect & { kosId: string };
export type MoveRequestRow = typeof moveRequest.$inferSelect;

/** An occupancy with its room's kos, locked when `lock` is set. */
export async function loadOccupancy(tx: OrgTx, occupancyId: string, options: { lock?: boolean } = {}): Promise<OccupancyRow> {
  const query = tx
    .select({ occupancy, kosId: room.kosId })
    .from(occupancy)
    .innerJoin(room, and(eq(room.id, occupancy.roomId), eq(room.orgId, occupancy.orgId)))
    .where(eq(occupancy.id, occupancyId));
  const [row] = options.lock ? await query.for("update", { of: occupancy }) : await query;
  if (!row) throw new NotFound("occupancy");
  return { ...row.occupancy, kosId: row.kosId };
}

/** A tenant's occupancy of a stay on `today`, locked. */
export async function currentOccupancy(tx: OrgTx, memberId: string, tenancyId: string, today: IsoDate): Promise<OccupancyRow> {
  const [row] = await tx
    .select({ occupancy, kosId: room.kosId })
    .from(occupancy)
    .innerJoin(room, and(eq(room.id, occupancy.roomId), eq(room.orgId, occupancy.orgId)))
    .where(
      and(
        eq(occupancy.memberId, memberId),
        eq(occupancy.tenancyId, tenancyId),
        lte(occupancy.startsOn, today),
        or(isNull(occupancy.endsOn), sql`${occupancy.endsOn} >= ${today}::date`),
      ),
    )
    .for("update", { of: occupancy });
  if (!row) throw new NotFound("occupancy");
  return { ...row.occupancy, kosId: row.kosId };
}

/** Requests that name any of these members, as the one asking or the one moving with them. */
export const involving = (memberIds: readonly string[]) =>
  or(inArray(moveRequest.memberId, [...memberIds]), inArray(moveRequest.withMemberId, [...memberIds]));

/**
 * Withdraws the waiting and pending requests these members are part of, when
 * they're leaving or being moved another way.
 */
export async function withdrawOpenRequests(tx: OrgTx, memberIds: readonly string[]): Promise<void> {
  await tx
    .update(moveRequest)
    .set({ status: "withdrawn" })
    .where(and(involving(memberIds), inArray(moveRequest.status, ["waiting", "pending"])));
}

/** An approved move these members are part of that hasn't happened yet. */
export async function bookedMove(tx: OrgTx, memberIds: readonly string[], today: IsoDate, options: { lock?: boolean } = {}): Promise<MoveRequestRow | null> {
  const query = tx
    .select()
    .from(moveRequest)
    .where(and(involving(memberIds), eq(moveRequest.status, "approved"), sql`${moveRequest.moveOn} > ${today}::date`));
  const [row] = options.lock ? await query.for("update") : await query;
  return row ?? null;
}

/** Approved moves whose date has come are done. Runs before anything that counts open requests. */
export async function finishMoves(tx: OrgTx, memberIds: readonly string[], today: IsoDate): Promise<void> {
  await tx
    .update(moveRequest)
    .set({ status: "done" })
    .where(and(involving(memberIds), eq(moveRequest.status, "approved"), lte(moveRequest.moveOn, today)));
}

/** The next place on a room's waitlist. Callers hold the room's lock. */
export async function nextPosition(tx: OrgTx, toRoomId: string): Promise<number> {
  const [row] = await tx
    .select({ last: sql<number>`coalesce(max(${moveRequest.position}), 0)::int` })
    .from(moveRequest)
    .where(eq(moveRequest.toRoomId, toRoomId));
  return row!.last + 1;
}

/** A stay booked in the room on or after `on`, or an open tenant code, means it isn't free for a new stay from `on`. */
export async function roomTakenFrom(tx: OrgTx, roomId: string, on: IsoDate): Promise<false | "stay" | "code"> {
  if ((await staysReachedFrom(tx, [roomId], on)).length > 0) return "stay";
  const [code] = await tx
    .select({ id: inviteCode.id })
    .from(inviteCode)
    .where(and(eq(inviteCode.roomId, roomId), eq(inviteCode.kind, "tenant"), openCode))
    .limit(1);
  return code ? "code" : false;
}

/**
 * Sets a stay's end from its occupancies: open while anyone's occupancy is,
 * else the last occupant's last day. Returns the end. A stay reopened over a
 * later booking in the room is refused as `room-booked`.
 */
export async function settleStay(tx: OrgTx, tenancyId: string): Promise<IsoDate | null> {
  const [row] = await tx
    .select({ endsOn: sql<string | null>`case when bool_or(${occupancy.endsOn} is null) then null else max(${occupancy.endsOn})::text end` })
    .from(occupancy)
    .where(eq(occupancy.tenancyId, tenancyId));
  const endsOn = row?.endsOn ?? null;
  try {
    await tx.transaction((sp) => sp.update(tenancy).set({ endsOn }).where(eq(tenancy.id, tenancyId)));
  } catch (error) {
    if (isViolation(error, "tenancy_room_no_overlap")) throw new Refused("room-booked");
    throw error;
  }
  return endsOn;
}

/**
 * Refuses a last day that runs into the next stay booked in the room, saying
 * when that one starts. settleStay() would refuse it too, without the day.
 */
export async function refuseBookedLastDay(tx: OrgTx, occ: OccupancyRow, lastDay: IsoDate): Promise<void> {
  const [next] = await tx
    .select({ startsOn: tenancy.startsOn, room: room.name })
    .from(tenancy)
    .innerJoin(room, eq(room.id, tenancy.roomId))
    .where(and(eq(tenancy.roomId, occ.roomId), ne(tenancy.id, occ.tenancyId), gt(tenancy.startsOn, occ.startsOn), lte(tenancy.startsOn, lastDay)))
    .orderBy(tenancy.startsOn)
    .limit(1);
  if (next) throw new Refused("last-day-booked", { room: next.room, startsOn: next.startsOn });
}

/** Tells everyone waiting for a room that it's free from a date. They stay on the waitlist and the owner chooses. */
export async function announceFreed(tx: OrgTx, orgId: string, kosId: string, roomId: string, freeFrom: IsoDate): Promise<string[]> {
  const waiting = await tx
    .select({ memberId: moveRequest.memberId, withMemberId: moveRequest.withMemberId })
    .from(moveRequest)
    .where(and(eq(moveRequest.toRoomId, roomId), eq(moveRequest.status, "waiting")));
  const memberIds = [...new Set(waiting.flatMap((r) => [r.memberId, r.withMemberId]).filter((m): m is string => m !== null))];
  await notify(
    tx,
    orgId,
    memberIds.map((memberId) => ({ kind: "room.freed" as const, memberId, kosId, params: { roomId, freeFrom } })),
  );
  return memberIds;
}

/** settleStay(), then tells the room's waitlist if the stay has ended. */
export async function settleAndAnnounce(
  tx: OrgTx,
  scope: { orgId: string; kosId: string; roomId: string },
  tenancyId: string,
): Promise<IsoDate | null> {
  const endsOn = await settleStay(tx, tenancyId);
  if (endsOn) await announceFreed(tx, scope.orgId, scope.kosId, scope.roomId, addDays(endsOn, 1));
  return endsOn;
}

export type MoveBooking = {
  orgId: string;
  kosId: string;
  /** Who's booking it, for the new stay's start rent. */
  bookedBy: string;
  fromRoomId: string;
  toRoomId: string;
  memberIds: readonly string[];
  moveOn: IsoDate;
  /** The kos's own date. */
  today: IsoDate;
};

/**
 * Books a move: the movers' occupancies end the day before `moveOn`, and a new
 * stay starts in the other room on `moveOn` at its price for new tenants. The
 * old stay ends if no one's left in it, and its room's waitlist hears.
 * A room the owner set to Under repair or Reserved is refused. One that isn't
 * free from `moveOn` comes back as `taken`, with nothing written, so an
 * approval can put the request back on the waitlist first.
 */
export async function bookMove(tx: OrgTx, booking: MoveBooking): Promise<{ tenancyId: string } | { taken: Refused }> {
  const target = await lockRoom(tx, booking.toRoomId);
  if (target.kosId !== booking.kosId) throw new NotFound("room");
  if (target.archivedAt) throw new Refused("room-archived");
  if (target.id === booking.fromRoomId) throw new Refused("same-room");
  if (booking.memberIds.length > target.maxOccupants) throw new Refused("room-too-small", { room: target.name });

  // Someone living there or booked hides the owner's setting, and it can't be changed then either.
  if (target.status !== "vacant" && (await staysReachedFrom(tx, [target.id], booking.today)).length === 0) {
    throw target.status === "maintenance" ? new Refused("room-under-repair", { room: target.name }) : new Refused("room-reserved", { room: target.name });
  }

  const leaving = await tx
    .select({ id: occupancy.id, tenancyId: occupancy.tenancyId, startsOn: occupancy.startsOn })
    .from(occupancy)
    .where(
      and(
        inArray(occupancy.memberId, [...booking.memberIds]),
        eq(occupancy.roomId, booking.fromRoomId),
        isNull(occupancy.endsOn),
      ),
    )
    .for("update");
  if (leaving.length !== booking.memberIds.length) throw new Refused("stay-changed");
  if (leaving.some((o) => o.startsOn >= booking.moveOn)) throw new Refused("move-before-start");

  const taken = await roomTakenFrom(tx, target.id, booking.moveOn);
  if (taken) return { taken: taken === "code" ? new Refused("room-code-held", { room: target.name }) : new Refused("room-taken", { room: target.name }) };

  await tx
    .update(occupancy)
    .set({ endsOn: addDays(booking.moveOn, -1) })
    .where(
      inArray(
        occupancy.id,
        leaving.map((o) => o.id),
      ),
    );
  await settleAndAnnounce(tx, { orgId: booking.orgId, kosId: booking.kosId, roomId: booking.fromRoomId }, leaving[0]!.tenancyId);

  const [created] = await tx
    .insert(tenancy)
    .values({ orgId: booking.orgId, roomId: target.id, startsOn: booking.moveOn })
    .returning({ id: tenancy.id });
  await tx.insert(tenancyRent).values({
    orgId: booking.orgId,
    tenancyId: created!.id,
    fromDate: booking.moveOn,
    amount: roomPrice(target, target),
    reason: "start",
    createdBy: booking.bookedBy,
  });
  await tx.insert(occupancy).values(
    booking.memberIds.map((memberId) => ({
      orgId: booking.orgId,
      roomId: target.id,
      tenancyId: created!.id,
      memberId,
      startsOn: booking.moveOn,
    })),
  );
  return { tenancyId: created!.id };
}

/**
 * Undoes a booked move before its date: the new stay's occupancies go (and the
 * stay, if no one's left in it), and the movers' old occupancies are open
 * again. Refused as `room-booked` when the old room has been booked since.
 */
export async function unbookMove(tx: OrgTx, request: MoveRequestRow): Promise<void> {
  const movers = [request.memberId, request.withMemberId].filter((m): m is string => m !== null);
  const moveOn = request.moveOn!;
  const removed = await tx
    .delete(occupancy)
    .where(and(inArray(occupancy.memberId, movers), eq(occupancy.roomId, request.toRoomId), eq(occupancy.startsOn, moveOn)))
    .returning({ tenancyId: occupancy.tenancyId });
  for (const tenancyId of new Set(removed.map((r) => r.tenancyId))) {
    const [left] = await tx.select({ id: occupancy.id }).from(occupancy).where(eq(occupancy.tenancyId, tenancyId)).limit(1);
    if (!left) await tx.delete(tenancy).where(eq(tenancy.id, tenancyId));
  }

  const reopened = await tx
    .update(occupancy)
    .set({ endsOn: null })
    .where(
      and(inArray(occupancy.memberId, movers), eq(occupancy.roomId, request.fromRoomId), eq(occupancy.endsOn, addDays(moveOn, -1))),
    )
    .returning({ tenancyId: occupancy.tenancyId });
  for (const tenancyId of new Set(reopened.map((r) => r.tenancyId))) await settleStay(tx, tenancyId);
}

/** Members of a request: the one asking and the one moving with them. */
export const moversOf = (request: Pick<MoveRequestRow, "memberId" | "withMemberId">): string[] =>
  [request.memberId, request.withMemberId].filter((m): m is string => m !== null);

/** A move request, locked. */
export async function loadMoveRequest(tx: OrgTx, requestId: string): Promise<MoveRequestRow> {
  const [row] = await tx.select().from(moveRequest).where(eq(moveRequest.id, requestId)).for("update");
  if (!row) throw new NotFound("moveRequest");
  return row;
}
