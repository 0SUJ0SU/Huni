import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { firstOfNextMonth, type IsoDate } from "@/lib/dates";
import { parseRoomRange, takenRoomNames } from "@/lib/room-range";
import type { Rupiah } from "@/i18n/format";
import { isViolation } from "../db/errors";
import { type ManualRoomStatus, memberProfile, moveRequest, room, roomType } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotFound, Refused } from "../errors";
import { invalid, notBefore, optionalText, price as checkPrice, requiredText } from "../input";
import { revokeOpenCodes } from "../invites/open-codes";
import { kosToday, loadKos } from "../kos/load";
import { notify } from "../notifications/notify";
import type { Actor } from "../permissions/can";
import { roomPrice } from "./price";
import { occupantsFrom, type RentReason, staysReachedFrom, writeRentChanges } from "./rent-change";
import { sharedRoomsFrom } from "./shared";
import { ROOM_NAME_MAX_LENGTH } from "@/lib/room-range";

export const ROOM_GROUP_MAX = 40;
const MANUAL_STATUSES: readonly ManualRoomStatus[] = ["vacant", "reserved", "maintenance"];

type RoomRow = typeof room.$inferSelect;
type TypeRow = typeof roomType.$inferSelect;

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

function checkStatus(status: string): ManualRoomStatus {
  if (!(MANUAL_STATUSES as readonly string[]).includes(status)) throw invalid("status");
  return status as ManualRoomStatus;
}

async function loadRoom(tx: OrgTx, roomId: string, options: { lock?: boolean } = {}): Promise<RoomRow> {
  const query = tx.select().from(room).where(eq(room.id, roomId));
  const [row] = options.lock ? await query.for("update") : await query;
  if (!row) throw new NotFound("room");
  return row;
}

/** An active type of this kos. Another kos's type counts as not found, since the room's foreign key needs the same kos. */
async function activeType(tx: OrgTx, roomTypeId: string, kosId: string): Promise<TypeRow> {
  const [type] = await tx
    .select()
    .from(roomType)
    .where(and(eq(roomType.id, roomTypeId), eq(roomType.kosId, kosId)));
  if (!type) throw new NotFound("roomType");
  if (type.archivedAt) throw new Refused("type-archived");
  return type;
}

/** Turns a clash on the active-name index into "There's already a room …". */
async function uniqueNames<T>(names: readonly string[], write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isViolation(error, "room_kos_id_name_active_unique")) throw new Refused("names-taken", { names });
    throw error;
  }
}

export type NewRooms = {
  /** One name, or the start of a range. */
  from: string;
  /** The end of a range. Empty or missing for one room. */
  to?: string;
  roomTypeId: string;
  groupLabel?: string | null;
  /** These rooms' own rent. Null, or the type's price, means they follow the type. */
  rentOverride?: number | null;
  status?: ManualRoomStatus;
};

/**
 * Adds one room, or a range like 3D to 3F, all of one type. If any name is
 * already used by an active room in the kos, nothing is added and the refusal
 * (`names-taken`) lists them.
 */
export async function addRooms(actor: Actor, kosId: string, input: NewRooms): Promise<{ roomIds: string[]; names: string[] }> {
  assertCan(actor, "room.create", kosId);
  const range = parseRoomRange(input.from, input.to);
  if (!range.ok) throw new Refused(`range-${range.error}`);
  const groupLabel = optionalText(input.groupLabel, ROOM_GROUP_MAX, "groupLabel");
  const status = checkStatus(input.status ?? "vacant");
  const override = input.rentOverride == null ? null : checkPrice(input.rentOverride, "rentOverride");

  return withOrg(scopeOf(actor), async (tx) => {
    await loadKos(tx, kosId, { lock: true });
    const type = await activeType(tx, input.roomTypeId, kosId);
    const existing = await tx
      .select({ name: room.name })
      .from(room)
      .where(and(eq(room.kosId, kosId), isNull(room.archivedAt)));
    const taken = takenRoomNames(
      range.names,
      existing.map((r) => r.name),
    );
    if (taken.length > 0) throw new Refused("names-taken", { names: taken });

    const rentOverride = override === null || override === type.price ? null : override;
    const rows = await uniqueNames(range.names, () =>
      tx
        .insert(room)
        .values(range.names.map((name) => ({ orgId: actor.orgId, kosId, roomTypeId: type.id, name, groupLabel, status, rentOverride })))
        .returning({ id: room.id, name: room.name }),
    );
    return { roomIds: rows.map((r) => r.id), names: rows.map((r) => r.name) };
  });
}

export type RoomChanges = {
  name?: string;
  roomTypeId?: string;
  groupLabel?: string | null;
  /** The room's own rent. Null clears it, so the room follows its type. */
  rentOverride?: number | null;
  status?: ManualRoomStatus;
};

type Plan = {
  next: Pick<RoomRow, "name" | "roomTypeId" | "groupLabel" | "rentOverride" | "status">;
  oldPrice: Rupiah;
  newPrice: Rupiah;
  reason: RentReason;
  today: IsoDate;
};

/** Checks the changes against the room as it is now, without writing. */
async function planChanges(tx: OrgTx, actor: Actor, current: RoomRow, changes: RoomChanges, now: Date): Promise<Plan> {
  assertCan(actor, "room.update", current.kosId);
  if ("rentOverride" in changes) assertCan(actor, "room.setRent", current.kosId);
  if (current.archivedAt) throw new Refused("room-archived");
  const today = kosToday(await loadKos(tx, current.kosId), now);

  const oldType = await tx.select().from(roomType).where(eq(roomType.id, current.roomTypeId)).then((r) => r[0]!);
  const newType = changes.roomTypeId && changes.roomTypeId !== current.roomTypeId ? await activeType(tx, changes.roomTypeId, current.kosId) : oldType;
  const next: Plan["next"] = {
    name: changes.name === undefined ? current.name : requiredText(changes.name, ROOM_NAME_MAX_LENGTH, "name"),
    roomTypeId: newType.id,
    groupLabel: changes.groupLabel === undefined ? current.groupLabel : optionalText(changes.groupLabel, ROOM_GROUP_MAX, "groupLabel"),
    rentOverride:
      changes.rentOverride === undefined ? current.rentOverride : changes.rentOverride === null ? null : checkPrice(changes.rentOverride, "rentOverride"),
    status: changes.status === undefined ? current.status : checkStatus(changes.status),
  };

  if (next.status === "maintenance" && current.status !== "maintenance") {
    if ((await staysReachedFrom(tx, [current.id], today)).length > 0) throw new Refused("room-not-empty-repair");
  }
  if (newType.id !== oldType.id && newType.maxOccupants < 2) {
    const [shared] = await sharedRoomsFrom(tx, { roomId: current.id }, today);
    if (shared) throw new Refused("room-full-for-type", { roomId: shared.id, room: shared.name });
  }
  return {
    next,
    oldPrice: roomPrice(current, oldType),
    newPrice: roomPrice(next, newType),
    reason: next.rentOverride !== current.rentOverride ? "room_rent_change" : "type_change",
    today,
  };
}

export type RoomRentImpact = {
  /** Whether the change gives current tenants a new rent, so a date is needed. */
  needsDate: boolean;
  newPrice: Rupiah;
  /** People living there from `from`. */
  tenants: number;
  /** Their names, by name, for "Rani and Ayu pay Rp1.950.000 from". */
  names: string[];
  today: IsoDate;
  defaultFrom: IsoDate;
};

/** For Edit room: whether to ask "From when do they pay {price}?". */
export async function roomRentImpact(actor: Actor, roomId: string, changes: RoomChanges, from?: IsoDate, now: Date = new Date()): Promise<RoomRentImpact> {
  return withOrg(scopeOf(actor), async (tx) => {
    const plan = await planChanges(tx, actor, await loadRoom(tx, roomId), changes, now);
    const stays = plan.newPrice === plan.oldPrice ? [] : await staysReachedFrom(tx, [roomId], from ?? plan.today);
    const occupants = await occupantsFrom(
      tx,
      stays.map((s) => s.tenancyId),
      from ?? plan.today,
    );
    const memberIds = [...new Set(occupants.map((o) => o.memberId))];
    const names =
      memberIds.length === 0
        ? []
        : await tx
            .select({ name: memberProfile.displayName })
            .from(memberProfile)
            .where(inArray(memberProfile.memberId, memberIds))
            .orderBy(memberProfile.displayName);
    return {
      needsDate: stays.length > 0,
      newPrice: plan.newPrice,
      tenants: memberIds.length,
      names: names.map((n) => n.name),
      today: plan.today,
      defaultFrom: firstOfNextMonth(plan.today),
    };
  });
}

/**
 * Edit room. A change of type or own rent that changes what current tenants
 * pay needs `rentFrom`, today or later in the kos. Their stays get a
 * `type_change` or `room_rent_change` row and they get `price.changed`. A type
 * change on a room with its own rent changes nothing they pay, so it needs no
 * date. Under repair needs a room with no active or upcoming stay, and a type
 * with max 1 is refused while two live there.
 */
export async function updateRoom(
  actor: Actor,
  roomId: string,
  changes: RoomChanges,
  options: { rentFrom?: IsoDate } = {},
  now: Date = new Date(),
): Promise<{ tenancyIds: string[]; notified: string[] }> {
  return withOrg(scopeOf(actor), async (tx) => {
    const current = await loadRoom(tx, roomId, { lock: true });
    const plan = await planChanges(tx, actor, current, changes, now);
    await uniqueNames([plan.next.name], () => tx.update(room).set(plan.next).where(eq(room.id, roomId)));
    if (plan.newPrice === plan.oldPrice) return { tenancyIds: [], notified: [] };

    const from = options.rentFrom;
    const reached = await staysReachedFrom(tx, [roomId], from ?? plan.today);
    if (reached.length === 0) return { tenancyIds: [], notified: [] };
    if (!from) throw new Refused("date-needed", { defaultFrom: firstOfNextMonth(plan.today) });
    notBefore(from, plan.today);
    return writeRentChanges(
      tx,
      { orgId: actor.orgId, memberId: actor.memberId },
      reached.map((s) => ({ ...s, kosId: current.kosId, amount: plan.newPrice })),
      { from, today: plan.today, reason: plan.reason },
    );
  });
}

/**
 * Refused with an active or upcoming stay. In the same step, the room's open
 * codes are revoked and requests waiting for it or pending are declined with
 * `moveRequest.decided`.
 */
export async function archiveRoom(actor: Actor, roomId: string, now: Date = new Date()): Promise<{ revokedCodes: number; declinedRequests: number }> {
  return withOrg(scopeOf(actor), async (tx) => {
    const current = await loadRoom(tx, roomId, { lock: true });
    assertCan(actor, "room.archive", current.kosId);
    if (current.archivedAt) return { revokedCodes: 0, declinedRequests: 0 };
    const today = kosToday(await loadKos(tx, current.kosId), now);
    if ((await staysReachedFrom(tx, [roomId], today)).length > 0) throw new Refused("room-not-empty-archive");

    const revokedCodes = await revokeOpenCodes(tx, { roomId });
    const declined = await tx
      .update(moveRequest)
      .set({ status: "declined", decidedBy: actor.memberId, decidedAt: new Date() })
      .where(and(eq(moveRequest.toRoomId, roomId), inArray(moveRequest.status, ["waiting", "pending"])))
      .returning({ id: moveRequest.id, memberId: moveRequest.memberId, withMemberId: moveRequest.withMemberId });
    await notify(
      tx,
      actor.orgId,
      declined.flatMap((r) =>
        [r.memberId, r.withMemberId].filter((m): m is string => m !== null).map((memberId) => ({
          kind: "moveRequest.decided" as const,
          memberId,
          kosId: current.kosId,
          params: { requestId: r.id, toRoomId: roomId, outcome: "declined", moveOn: null },
        })),
      ),
    );
    await tx.update(room).set({ archivedAt: new Date() }).where(eq(room.id, roomId));
    return { revokedCodes, declinedRequests: declined.length };
  });
}

/**
 * Refused when an active room has since taken its name ("There's already a
 * room 3D"). A room whose type has since been archived comes back with
 * `roomTypeId`, an active type of its kos. Without one it's refused with
 * `type-archived`. The room is empty, so the new type changes no one's rent.
 */
export async function restoreRoom(actor: Actor, roomId: string, options: { roomTypeId?: string } = {}): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const current = await loadRoom(tx, roomId, { lock: true });
    assertCan(actor, "room.restore", current.kosId);
    if (!current.archivedAt) return;
    const [own] = await tx.select({ archivedAt: roomType.archivedAt }).from(roomType).where(eq(roomType.id, current.roomTypeId));
    const roomTypeId = own?.archivedAt && options.roomTypeId ? (await activeType(tx, options.roomTypeId, current.kosId)).id : (await activeType(tx, current.roomTypeId, current.kosId)).id;
    const [clash] = await tx
      .select({ id: room.id })
      .from(room)
      .where(and(eq(room.kosId, current.kosId), eq(room.name, current.name), isNull(room.archivedAt)));
    if (clash) throw new Refused("names-taken", { names: [current.name] });
    await uniqueNames([current.name], () => tx.update(room).set({ archivedAt: null, roomTypeId }).where(eq(room.id, roomId)));
  });
}
