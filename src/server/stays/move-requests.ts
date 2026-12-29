import "server-only";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import { orgOwnerName } from "../auth/session";
import { isViolation } from "../db/errors";
import { moveOutNotice, moveRequest, occupancy } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotFound, Refused } from "../errors";
import { isoDate, notBefore } from "../input";
import { lockRoom } from "../invites/invites";
import { kosToday, loadKos } from "../kos/load";
import { type MoveDecision, notify } from "../notifications/notify";
import type { Actor } from "../permissions/can";
import {
  bookMove,
  currentOccupancy,
  finishMoves,
  involving,
  loadMoveRequest,
  type MoveRequestRow,
  moversOf,
  nextPosition,
  roomTakenFrom,
  unbookMove,
} from "./booking";

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

function decided(request: MoveRequestRow, kosId: string, decision: MoveDecision) {
  return moversOf(request).map((memberId) => ({
    kind: "moveRequest.decided" as const,
    memberId,
    kosId,
    params: { requestId: request.id, toRoomId: request.toRoomId, ...decision },
  }));
}

export type NewMoveRequest = {
  toRoomId: string;
  /** The other occupant of the stay, moving too. */
  withMemberId?: string | null;
};

/**
 * A current tenant asks to move to another room in their kos, alone or with
 * the person they share with. A free room goes to the owner (`pending`). A room
 * that's occupied, booked or has an open code puts them on its waitlist
 * (`waiting`). One open request per tenant, none while their stay is ending
 * or a move-out notice is waiting.
 */
export async function createMoveRequest(
  actor: Actor,
  input: NewMoveRequest,
  now: Date = new Date(),
): Promise<{ requestId: string; status: "pending" | "waiting" }> {
  const kosId = actor.tenantKosId ?? undefined;
  assertCan(actor, "moveRequest.create", kosId);
  return withOrg(scopeOf(actor), async (tx) => {
    const today = kosToday(await loadKos(tx, kosId!), now);
    const occ = await currentOccupancy(tx, actor.memberId, actor.tenancyId!, today);
    if (occ.endsOn !== null) throw new Refused("own-stay-ending", { owner: (await orgOwnerName(tx)) ?? "" });
    const [notice] = await tx
      .select({ id: moveOutNotice.id })
      .from(moveOutNotice)
      .where(and(eq(moveOutNotice.occupancyId, occ.id), eq(moveOutNotice.status, "sent")));
    if (notice) throw new Refused("notice-open");

    const movers = [actor.memberId];
    if (input.withMemberId) {
      const [other] = await tx
        .select({ id: occupancy.id })
        .from(occupancy)
        .where(
          and(
            eq(occupancy.tenancyId, occ.tenancyId),
            eq(occupancy.memberId, input.withMemberId),
            ne(occupancy.id, occ.id),
            isNull(occupancy.endsOn),
          ),
        );
      if (!other) throw new Refused("not-sharing");
      movers.push(input.withMemberId);
    }

    const target = await lockRoom(tx, input.toRoomId);
    if (target.kosId !== kosId) throw new NotFound("room");
    if (target.archivedAt) throw new Refused("room-archived");
    if (target.id === occ.roomId) throw new Refused("same-room");
    if (movers.length > target.maxOccupants) throw new Refused("room-too-small", { room: target.name });

    await finishMoves(tx, movers, today);
    await refuseOpenRequest(tx, movers);
    const status = (await roomTakenFrom(tx, target.id, today)) ? "waiting" : "pending";
    try {
      const [row] = await tx.transaction(async (sp) =>
        sp
          .insert(moveRequest)
          .values({
            orgId: actor.orgId,
            kosId: kosId!,
            memberId: actor.memberId,
            withMemberId: movers[1] ?? null,
            fromRoomId: occ.roomId,
            toRoomId: target.id,
            status,
            position: await nextPosition(sp, target.id),
          })
          .returning({ id: moveRequest.id }),
      );
      return { requestId: row!.id, status };
    } catch (error) {
      if (isViolation(error, "move_request_member_id_open_unique")) throw new Refused("request-open");
      throw error;
    }
  });
}

async function refuseOpenRequest(tx: OrgTx, memberIds: readonly string[]): Promise<void> {
  const [open] = await tx
    .select({ id: moveRequest.id })
    .from(moveRequest)
    .where(and(involving(memberIds), inArray(moveRequest.status, ["waiting", "pending", "approved"])))
    .limit(1);
  if (open) throw new Refused("request-open");
}

/**
 * The tenant takes back a request that's waiting or pending. An approved one
 * has a booked move behind it, so only the owner can undo it (`move-approved`).
 */
export async function withdrawMoveRequest(actor: Actor, requestId: string): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const request = await loadMoveRequest(tx, requestId);
    assertCan(actor, "moveRequest.withdraw", request.kosId, { memberId: request.memberId });
    if (request.status === "approved") throw new Refused("move-approved", { owner: (await orgOwnerName(tx)) ?? "" });
    if (request.status !== "waiting" && request.status !== "pending") return;
    await tx.update(moveRequest).set({ status: "withdrawn" }).where(eq(moveRequest.id, request.id));
  });
}

/**
 * The owner approves a waiting or pending request with a move date, today or
 * later. The move is booked at once (see bookMove()). If someone is booked
 * into the room on that date or an open code holds it, the request goes back
 * to `waiting` and the approval is refused as `room-taken` or
 * `room-code-held`. A room under repair or marked Reserved is refused too, and
 * the request stays as it was. Other pending requests for the room go back to
 * waiting, since it's now taken.
 */
export async function approveMoveRequest(
  actor: Actor,
  requestId: string,
  input: { moveOn: IsoDate },
  now: Date = new Date(),
): Promise<{ tenancyId: string }> {
  const asked = isoDate(input.moveOn, "moveOn");
  const outcome = await withOrg(scopeOf(actor), async (tx) => {
    const request = await loadMoveRequest(tx, requestId);
    assertCan(actor, "moveRequest.decide", request.kosId);
    if (request.status !== "waiting" && request.status !== "pending") throw new Refused("request-closed");
    const today = kosToday(await loadKos(tx, request.kosId), now);
    const moveOn = notBefore(asked, today);

    const booked = await bookMove(tx, {
      orgId: actor.orgId,
      kosId: request.kosId,
      bookedBy: actor.memberId,
      fromRoomId: request.fromRoomId,
      toRoomId: request.toRoomId,
      memberIds: moversOf(request),
      moveOn,
      today,
    });
    if ("taken" in booked) {
      await tx.update(moveRequest).set({ status: "waiting" }).where(eq(moveRequest.id, request.id));
      return booked;
    }

    await tx
      .update(moveRequest)
      .set({ status: "approved", moveOn, decidedBy: actor.memberId, decidedAt: now })
      .where(eq(moveRequest.id, request.id));
    await tx
      .update(moveRequest)
      .set({ status: "waiting" })
      .where(and(eq(moveRequest.toRoomId, request.toRoomId), eq(moveRequest.status, "pending")));
    await notify(tx, actor.orgId, decided(request, request.kosId, { outcome: "approved", moveOn }));
    return booked;
  });
  // Thrown after commit, so the request stays back on the waitlist.
  if ("taken" in outcome) throw outcome.taken;
  return outcome;
}

/** The owner declines a waiting or pending request. */
export async function declineMoveRequest(actor: Actor, requestId: string, now: Date = new Date()): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const request = await loadMoveRequest(tx, requestId);
    assertCan(actor, "moveRequest.decide", request.kosId);
    if (request.status === "declined") return;
    if (request.status !== "waiting" && request.status !== "pending") throw new Refused("request-closed");
    await tx
      .update(moveRequest)
      .set({ status: "declined", decidedBy: actor.memberId, decidedAt: now })
      .where(eq(moveRequest.id, request.id));
    await notify(tx, actor.orgId, decided(request, request.kosId, { outcome: "declined", moveOn: null }));
  });
}

/**
 * The owner undoes an approved move, theirs or a tenant's, before its date:
 * the booked stay goes and the old one is open again (see unbookMove()). The
 * request ends `declined` and the movers hear.
 */
export async function cancelMove(actor: Actor, requestId: string, now: Date = new Date()): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const request = await loadMoveRequest(tx, requestId);
    assertCan(actor, "moveRequest.decide", request.kosId);
    if (request.status !== "approved") throw new Refused("request-closed");
    const today = kosToday(await loadKos(tx, request.kosId), now);
    if (request.moveOn! <= today) throw new Refused("move-started");
    await unbookMove(tx, request);
    await tx
      .update(moveRequest)
      .set({ status: "declined", decidedBy: actor.memberId, decidedAt: now })
      .where(eq(moveRequest.id, request.id));
    await notify(tx, actor.orgId, decided(request, request.kosId, { outcome: "cancelled", moveOn: request.moveOn! }));
  });
}
