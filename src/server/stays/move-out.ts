import "server-only";
import { eq, and, gt } from "drizzle-orm";
import { addDays, type IsoDate } from "@/lib/dates";
import { orgOwnerMemberId } from "../auth/better-auth";
import { orgOwnerName } from "../auth/session";
import { isViolation } from "../db/errors";
import { moveOutNotice, moveOutReason, moveRequest, occupancy } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotFound, Refused } from "../errors";
import { invalid, isoDate } from "../input";
import { kosToday, loadKos } from "../kos/load";
import { type CancelledByNotice, notify } from "../notifications/notify";
import type { Actor } from "../permissions/can";
import {
  bookedMove,
  currentOccupancy,
  finishMoves,
  loadOccupancy,
  type MoveRequestRow,
  moversOf,
  refuseBookedLastDay,
  settleAndAnnounce,
  settleStay,
  unbookMove,
  withdrawOpenRequests,
} from "./booking";

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

export type MoveOutReason = (typeof moveOutReason.enumValues)[number];
type NoticeRow = typeof moveOutNotice.$inferSelect;

async function loadNotice(tx: OrgTx, noticeId: string): Promise<NoticeRow> {
  const [row] = await tx.select().from(moveOutNotice).where(eq(moveOutNotice.id, noticeId)).for("update");
  if (!row) throw new NotFound("moveOutNotice");
  return row;
}

/**
 * The notice and its occupancy, both locked. The occupancy goes first, as in
 * sendMoveOutNotice(), so the two never wait on each other.
 */
async function lockNoticeAndOccupancy(tx: OrgTx, noticeId: string) {
  const [found] = await tx.select({ occupancyId: moveOutNotice.occupancyId }).from(moveOutNotice).where(eq(moveOutNotice.id, noticeId));
  if (!found) throw new NotFound("moveOutNotice");
  const occ = await loadOccupancy(tx, found.occupancyId, { lock: true });
  return { occ, notice: await loadNotice(tx, noticeId) };
}

async function ownerNameOr(tx: OrgTx): Promise<{ owner: string }> {
  return { owner: (await orgOwnerName(tx)) ?? "" };
}

/**
 * Undoes the approved move a tenant asked for, so they can give notice on the
 * room they're in. Whoever was moving with them stays there too, and hears.
 * When their room has been booked by someone else since, only the owner can
 * sort it out (`move-approved`). Returns what the owner's Update says about it.
 */
async function withdrawApprovedMove(tx: OrgTx, actor: Actor, move: MoveRequestRow): Promise<CancelledByNotice> {
  try {
    await unbookMove(tx, move);
  } catch (error) {
    if (error instanceof Refused && error.code === "room-booked") throw new Refused("move-approved", await ownerNameOr(tx));
    throw error;
  }
  await tx.update(moveRequest).set({ status: "withdrawn" }).where(eq(moveRequest.id, move.id));
  const others = moversOf(move).filter((memberId) => memberId !== actor.memberId);
  await notify(
    tx,
    actor.orgId,
    others.map((memberId) => ({
      kind: "moveRequest.decided" as const,
      memberId,
      kosId: move.kosId,
      params: { requestId: move.id, toRoomId: move.toRoomId, outcome: "cancelled" as const, moveOn: move.moveOn! },
    })),
  );
  return { moveRoomId: move.toRoomId, moveOn: move.moveOn!, withMemberId: others[0] ?? null };
}

/**
 * A current tenant gives notice. The last day is at least the kos's notice
 * period from today in the kos. Their open move request is withdrawn in the
 * same step. That undoes an approved one, so the caller says the tenant was
 * told (`cancelsMove`), else it's refused as `move-just-approved`. Also
 * refused while a move the owner made is booked for them, or their stay
 * already has an end.
 */
export async function sendMoveOutNotice(
  actor: Actor,
  input: { lastDay: IsoDate; reason?: MoveOutReason | null; cancelsMove?: boolean },
  now: Date = new Date(),
): Promise<{ noticeId: string }> {
  const kosId = actor.tenantKosId ?? undefined;
  assertCan(actor, "moveOut.create", kosId);
  const lastDay = isoDate(input.lastDay, "lastDay");
  const reason = input.reason ?? null;
  if (reason !== null && !(moveOutReason.enumValues as readonly string[]).includes(reason)) throw invalid("reason");
  const ownerMemberId = await orgOwnerMemberId(actor.orgId);

  return withOrg(scopeOf(actor), async (tx) => {
    const kosRow = await loadKos(tx, kosId!);
    const today = kosToday(kosRow, now);
    const earliest = addDays(today, kosRow.noticePeriodDays);
    if (lastDay < earliest) throw new Refused("too-soon", { earliest });
    // Requests are locked before the occupancy, as when the owner approves or cancels one.
    await finishMoves(tx, [actor.memberId], today);
    const move = await bookedMove(tx, [actor.memberId], today, { lock: true });
    if (move?.byOwner) throw new Refused("move-approved", await ownerNameOr(tx));
    if (move && !input.cancelsMove) throw new Refused("move-just-approved", await ownerNameOr(tx));
    const cancelled = move ? await withdrawApprovedMove(tx, actor, move) : {};
    await withdrawOpenRequests(tx, [actor.memberId]);

    const occ = await currentOccupancy(tx, actor.memberId, actor.tenancyId!, today);
    if (occ.endsOn !== null) throw new Refused("own-stay-ending", await ownerNameOr(tx));

    let noticeId: string;
    try {
      const [row] = await tx.transaction((sp) =>
        sp
          .insert(moveOutNotice)
          .values({ orgId: actor.orgId, memberId: actor.memberId, occupancyId: occ.id, lastDay, reason })
          .returning({ id: moveOutNotice.id }),
      );
      noticeId = row!.id;
    } catch (error) {
      if (isViolation(error, "move_out_notice_occupancy_id_open_unique")) throw new Refused("notice-open");
      throw error;
    }
    await notify(tx, actor.orgId, [
      { kind: "moveOut.sent", memberId: ownerMemberId, kosId: occ.kosId, params: { noticeId, memberId: actor.memberId, lastDay, ...cancelled } },
    ]);
    return { noticeId };
  });
}

/**
 * The tenant takes back a notice the owner hasn't confirmed. Once confirmed,
 * it's refused as `notice-confirmed` with the owner's name: only they can
 * cancel it now.
 */
export async function withdrawMoveOutNotice(actor: Actor, noticeId: string): Promise<void> {
  const ownerMemberId = await orgOwnerMemberId(actor.orgId);
  await withOrg(scopeOf(actor), async (tx) => {
    const notice = await loadNotice(tx, noticeId);
    const occ = await loadOccupancy(tx, notice.occupancyId);
    if (notice.memberId === actor.memberId) {
      if (notice.status === "withdrawn") return;
      if (notice.status === "confirmed") throw new Refused("notice-confirmed", await ownerNameOr(tx));
    }
    assertCan(actor, "moveOut.withdraw", occ.kosId, { memberId: notice.memberId, noticeStatus: notice.status });
    await tx.update(moveOutNotice).set({ status: "withdrawn" }).where(eq(moveOutNotice.id, notice.id));
    await notify(tx, actor.orgId, [
      { kind: "moveOut.withdrawn", memberId: ownerMemberId, kosId: occ.kosId, params: { noticeId, memberId: notice.memberId } },
    ]);
  });
}

/**
 * The owner confirms a notice, with its date or another one from the stay's
 * first day on. Confirming again changes the date. The occupancy ends that
 * day, the stay ends with its last occupant, and the room's waitlist hears.
 */
export async function confirmMoveOutNotice(
  actor: Actor,
  noticeId: string,
  input: { lastDay?: IsoDate } = {},
  now: Date = new Date(),
): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const { occ, notice } = await lockNoticeAndOccupancy(tx, noticeId);
    assertCan(actor, "moveOut.confirm", occ.kosId);
    if (notice.status !== "sent" && notice.status !== "confirmed") throw new Refused("notice-closed");
    const lastDay = input.lastDay === undefined ? notice.lastDay : isoDate(input.lastDay, "lastDay");
    if (lastDay < occ.startsOn) throw new Refused("before-start", { startsOn: occ.startsOn });
    if (notice.status === "confirmed" && lastDay === occ.endsOn) return;
    await refuseBookedLastDay(tx, occ, lastDay);

    await tx.update(occupancy).set({ endsOn: lastDay }).where(eq(occupancy.id, occ.id));
    await tx
      .update(moveOutNotice)
      .set({ status: "confirmed", lastDay, confirmedBy: actor.memberId, confirmedAt: now })
      .where(eq(moveOutNotice.id, notice.id));
    await settleAndAnnounce(tx, { orgId: actor.orgId, kosId: occ.kosId, roomId: occ.roomId }, occ.tenancyId);
    await notify(tx, actor.orgId, [{ kind: "moveOut.confirmed", memberId: notice.memberId, kosId: occ.kosId, params: { noticeId, lastDay } }]);
  });
}

/**
 * The owner cancels a confirmed notice whose last day hasn't passed: the
 * tenant stays on. Refused as `move-depends` while an approved move into the
 * room is booked, and as `room-booked` if the room has a stay booked after it.
 */
export async function cancelMoveOutNotice(actor: Actor, noticeId: string, now: Date = new Date()): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const { occ, notice } = await lockNoticeAndOccupancy(tx, noticeId);
    assertCan(actor, "moveOut.cancel", occ.kosId);
    if (notice.status === "cancelled") return;
    if (notice.status !== "confirmed") throw new Refused("notice-not-confirmed");
    const today = kosToday(await loadKos(tx, occ.kosId), now);
    if (notice.lastDay < today) throw new Refused("notice-past");
    const [move] = await tx
      .select({ id: moveRequest.id })
      .from(moveRequest)
      .where(and(eq(moveRequest.toRoomId, occ.roomId), eq(moveRequest.status, "approved"), gt(moveRequest.moveOn, notice.lastDay)))
      .limit(1);
    if (move) throw new Refused("move-depends", { requestId: move.id });

    await tx.update(occupancy).set({ endsOn: null }).where(eq(occupancy.id, occ.id));
    await tx.update(moveOutNotice).set({ status: "cancelled" }).where(eq(moveOutNotice.id, notice.id));
    await settleStay(tx, occ.tenancyId);
    await notify(tx, actor.orgId, [{ kind: "moveOut.cancelled", memberId: notice.memberId, kosId: occ.kosId, params: { noticeId } }]);
  });
}
