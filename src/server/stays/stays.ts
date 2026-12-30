import "server-only";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import { moveOutNotice, moveRequest, occupancy, tenancy, tenancyRent } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan, Refused } from "../errors";
import { isoDate, notBefore } from "../input";
import { kosToday, loadKos } from "../kos/load";
import { notify } from "../notifications/notify";
import type { Actor } from "../permissions/can";
import { rentOn } from "../rooms/price";
import { bookedMove, bookMove, finishMoves, involving, loadOccupancy, nextPosition, refuseBookedLastDay, settleAndAnnounce, withdrawOpenRequests } from "./booking";

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

export type MoveTenant = {
  toRoomId: string;
  moveOn: IsoDate;
  /** Moves the other occupant of the stay too. */
  withOther?: boolean;
};

/**
 * The owner moves a tenant, and the other occupant if asked, to a free room in
 * the same kos from `moveOn` (today or later). Their stay ends the day before
 * and a new one starts at the new room's price for new tenants. It's saved as
 * an approved move request, so cancelMove() can undo it before the date. The
 * movers' waiting and pending requests are withdrawn.
 */
export async function moveTenant(
  actor: Actor,
  occupancyId: string,
  input: MoveTenant,
  now: Date = new Date(),
): Promise<{ requestId: string; tenancyId: string }> {
  const asked = isoDate(input.moveOn, "moveOn");
  return withOrg(scopeOf(actor), async (tx) => {
    const occ = await loadOccupancy(tx, occupancyId, { lock: true });
    assertCan(actor, "stay.move", occ.kosId);
    const today = kosToday(await loadKos(tx, occ.kosId), now);
    const moveOn = notBefore(asked, today);
    if (occ.endsOn !== null) throw new Refused("stay-ending");

    const movers = [occ.memberId];
    if (input.withOther) {
      const others = await tx
        .select({ memberId: occupancy.memberId })
        .from(occupancy)
        .where(and(eq(occupancy.tenancyId, occ.tenancyId), ne(occupancy.id, occ.id), isNull(occupancy.endsOn)));
      if (others.length !== 1) throw new Refused("not-sharing");
      movers.push(others[0]!.memberId);
    }

    await finishMoves(tx, movers, today);
    if (await bookedMove(tx, movers, today)) throw new Refused("move-booked");
    await withdrawOpenRequests(tx, movers);

    const booked = await bookMove(tx, {
      orgId: actor.orgId,
      kosId: occ.kosId,
      bookedBy: actor.memberId,
      fromRoomId: occ.roomId,
      toRoomId: input.toRoomId,
      memberIds: movers,
      moveOn,
      today,
    });
    if ("taken" in booked) throw booked.taken;

    const [request] = await tx
      .insert(moveRequest)
      .values({
        orgId: actor.orgId,
        kosId: occ.kosId,
        memberId: occ.memberId,
        withMemberId: movers[1] ?? null,
        fromRoomId: occ.roomId,
        toRoomId: input.toRoomId,
        status: "approved",
        position: await nextPosition(tx, input.toRoomId),
        moveOn,
        decidedBy: actor.memberId,
        decidedAt: now,
        byOwner: true,
      })
      .returning({ id: moveRequest.id });
    await notify(
      tx,
      actor.orgId,
      movers.map((memberId) => ({
        kind: "stay.moved" as const,
        memberId,
        kosId: occ.kosId,
        params: { fromRoomId: occ.roomId, toRoomId: input.toRoomId, moveOn },
      })),
    );
    return { requestId: request!.id, tenancyId: booked.tenancyId };
  });
}

/**
 * Checks a tenant out: their occupancy ends on `lastDay`, any date from its
 * first day on, so the owner can record a move-out that already happened.
 * Someone with a last day already gets a new one, sooner or later, unless the
 * room has a stay booked by then (`last-day-booked`).
 * The stay ends with its last occupant, and the room's waitlist hears. A notice
 * the tenant sent is closed as confirmed with this date. Their waiting and
 * pending move requests are withdrawn.
 */
export async function endStay(actor: Actor, occupancyId: string, input: { lastDay: IsoDate }, now: Date = new Date()): Promise<void> {
  const lastDay = isoDate(input.lastDay, "lastDay");
  await withOrg(scopeOf(actor), async (tx) => {
    const occ = await loadOccupancy(tx, occupancyId, { lock: true });
    assertCan(actor, "stay.end", occ.kosId);
    const today = kosToday(await loadKos(tx, occ.kosId), now);
    if (occ.startsOn > today) throw new Refused("stay-upcoming");
    if (occ.endsOn !== null && occ.endsOn < today) throw new Refused("stay-ended");
    if (lastDay < occ.startsOn) throw new Refused("before-start", { startsOn: occ.startsOn });
    await finishMoves(tx, [occ.memberId], today);
    if (await bookedMove(tx, [occ.memberId], today)) throw new Refused("move-booked");
    if (lastDay === occ.endsOn) return;
    await refuseBookedLastDay(tx, occ, lastDay);

    await tx.update(occupancy).set({ endsOn: lastDay }).where(eq(occupancy.id, occ.id));
    await tx
      .update(moveOutNotice)
      .set({ status: "confirmed", lastDay, confirmedBy: actor.memberId, confirmedAt: now })
      .where(and(eq(moveOutNotice.occupancyId, occ.id), inArray(moveOutNotice.status, ["sent", "confirmed"])));
    await withdrawOpenRequests(tx, [occ.memberId]);
    await settleAndAnnounce(tx, { orgId: actor.orgId, kosId: occ.kosId, roomId: occ.roomId }, occ.tenancyId);
    await notify(tx, actor.orgId, [
      { kind: "stay.ended", memberId: occ.memberId, kosId: occ.kosId, params: { roomId: occ.roomId, lastDay } },
    ]);
  });
}

/**
 * Cancels a stay that hasn't started. There's no history yet, so the occupancy
 * is deleted, and the stay too when no one else is in it. A tenant with no
 * other stay loses access. A stay a booked move starts is undone with
 * cancelMove() instead.
 */
export async function cancelStay(actor: Actor, occupancyId: string, now: Date = new Date()): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const occ = await loadOccupancy(tx, occupancyId, { lock: true });
    assertCan(actor, "stay.cancel", occ.kosId);
    const today = kosToday(await loadKos(tx, occ.kosId), now);
    if (occ.startsOn <= today) throw new Refused("stay-started");
    const [move] = await tx
      .select({ id: moveRequest.id })
      .from(moveRequest)
      .where(
        and(
          involving([occ.memberId]),
          eq(moveRequest.status, "approved"),
          eq(moveRequest.toRoomId, occ.roomId),
          eq(moveRequest.moveOn, occ.startsOn),
        ),
      );
    if (move) throw new Refused("move-booked");

    await tx.delete(occupancy).where(eq(occupancy.id, occ.id));
    const rest = await tx.select({ startsOn: occupancy.startsOn }).from(occupancy).where(eq(occupancy.tenancyId, occ.tenancyId));
    if (rest.length === 0) {
      await tx.delete(tenancy).where(eq(tenancy.id, occ.tenancyId));
      return;
    }
    // The stay now starts with whoever's left. Its first rent moves with it.
    const startsOn = rest.map((r) => r.startsOn).sort()[0]!;
    const [stay] = await tx.select({ startsOn: tenancy.startsOn }).from(tenancy).where(eq(tenancy.id, occ.tenancyId));
    if (stay!.startsOn >= startsOn) return;
    const rents = await tx.select().from(tenancyRent).where(eq(tenancyRent.tenancyId, occ.tenancyId));
    const amount = rentOn(rents, startsOn)!;
    const start = rents.find((r) => r.reason === "start");
    await tx.update(tenancy).set({ startsOn }).where(eq(tenancy.id, occ.tenancyId));
    await tx.delete(tenancyRent).where(
      inArray(
        tenancyRent.id,
        rents.filter((r) => r.fromDate <= startsOn).map((r) => r.id),
      ),
    );
    await tx.insert(tenancyRent).values({
      orgId: actor.orgId,
      tenancyId: occ.tenancyId,
      fromDate: startsOn,
      amount,
      reason: "start",
      createdBy: start?.createdBy ?? actor.memberId,
    });
  });
}
