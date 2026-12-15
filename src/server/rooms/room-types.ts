import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { firstOfNextMonth, type IsoDate, maxDate } from "@/lib/dates";
import type { Rupiah } from "@/i18n/format";
import { FACILITY_KEYS, type FacilityKey, room, roomType } from "../db/schema/huni";
import { isViolation } from "../db/errors";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotFound, Refused } from "../errors";
import { invalid, notBefore, optionalText, price as checkPrice, requiredText } from "../input";
import { kosToday, loadKos } from "../kos/load";
import type { Actor } from "../permissions/can";
import { occupantsFrom, staysReachedFrom, writeRentChanges } from "./rent-change";
import { sharedRoomsFrom } from "./shared";

export const ROOM_TYPE_NAME_MAX = 40;
export const ROOM_TYPE_SIZE_MAX = 20;
export const CUSTOM_FACILITIES_MAX = 10;
export const CUSTOM_FACILITY_MAX = 30;

export type RoomTypeDetails = {
  name: string;
  sizeLabel?: string | null;
  maxOccupants: number;
  facilities: readonly string[];
  customFacilities: readonly string[];
};

export type NewRoomType = RoomTypeDetails & { price: number };

type RoomTypeRow = typeof roomType.$inferSelect;

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

function checkDetails(input: RoomTypeDetails) {
  if (input.maxOccupants !== 1 && input.maxOccupants !== 2) throw invalid("maxOccupants");
  const known = new Set<string>(FACILITY_KEYS);
  if (input.facilities.some((f) => !known.has(f))) throw invalid("facilities");
  const custom = [...new Set(input.customFacilities.map((f) => f.trim()).filter((f) => f !== ""))];
  if (custom.length > CUSTOM_FACILITIES_MAX || custom.some((f) => [...f].length > CUSTOM_FACILITY_MAX)) throw invalid("customFacilities");
  return {
    name: requiredText(input.name, ROOM_TYPE_NAME_MAX, "name"),
    sizeLabel: optionalText(input.sizeLabel, ROOM_TYPE_SIZE_MAX, "sizeLabel"),
    maxOccupants: input.maxOccupants,
    facilities: FACILITY_KEYS.filter((k) => input.facilities.includes(k)) as FacilityKey[],
    customFacilities: custom,
  };
}

/** Runs `write`, turning a clash on the active-name index into "There's already a type called …". */
async function uniqueName<T>(name: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isViolation(error, "room_type_kos_id_name_active_unique")) throw new Refused("type-name-taken", { name });
    throw error;
  }
}

async function loadType(tx: OrgTx, roomTypeId: string, options: { lock?: boolean } = {}): Promise<RoomTypeRow> {
  const query = tx.select().from(roomType).where(eq(roomType.id, roomTypeId));
  const [row] = options.lock ? await query.for("update") : await query;
  if (!row) throw new NotFound("roomType");
  return row;
}

/** A new room type in a kos (spec section 10, Room type). */
export async function createRoomType(actor: Actor, kosId: string, input: NewRoomType): Promise<{ roomTypeId: string }> {
  assertCan(actor, "roomType.create", kosId);
  const details = checkDetails(input);
  const typePrice = checkPrice(input.price, "price");
  return withOrg(scopeOf(actor), (tx) =>
    uniqueName(details.name, async () => {
      const [row] = await tx
        .insert(roomType)
        .values({ orgId: actor.orgId, kosId, ...details, price: typePrice })
        .returning({ id: roomType.id });
      return { roomTypeId: row!.id };
    }),
  );
}

/**
 * Name, size, max occupants and facilities. Lowering max occupants to 1 is
 * refused while a room of the type has two people at once from today on,
 * naming the room (spec section 13). The price has its own writer.
 */
export async function updateRoomType(actor: Actor, roomTypeId: string, input: RoomTypeDetails, now: Date = new Date()): Promise<void> {
  const details = checkDetails(input);
  await withOrg(scopeOf(actor), async (tx) => {
    const type = await loadType(tx, roomTypeId, { lock: true });
    assertCan(actor, "roomType.update", type.kosId);
    if (type.archivedAt) throw new Refused("type-archived");
    if (details.maxOccupants < type.maxOccupants) {
      const today = kosToday(await loadKos(tx, type.kosId), now);
      const [shared] = await sharedRoomsFrom(tx, { roomTypeId }, today);
      if (shared) throw new Refused("type-has-shared-room", { roomId: shared.id, room: shared.name });
    }
    await uniqueName(details.name, () => tx.update(roomType).set(details).where(eq(roomType.id, roomTypeId)));
  });
}

export type PriceChangeImpact = {
  /** Stays a change from `from` would give a new rent. */
  stays: number;
  /** People living in them: the count in "Save and notify {count} tenants". */
  tenants: number;
  /** Active rooms of the type with their own rent, which keep it: "3A and 3B keep their own rent." */
  roomsWithOwnRent: { id: string; name: string }[];
  today: IsoDate;
  /** The 1st of next month in the kos. */
  defaultFrom: IsoDate;
};

async function impactIn(tx: OrgTx, type: RoomTypeRow, from: IsoDate | null, now: Date): Promise<PriceChangeImpact & { roomIds: string[] }> {
  const today = kosToday(await loadKos(tx, type.kosId), now);
  const rooms = await tx
    .select({ id: room.id, name: room.name, rentOverride: room.rentOverride })
    .from(room)
    .where(and(eq(room.roomTypeId, type.id), isNull(room.archivedAt)))
    .orderBy(room.name);
  const roomIds = rooms.filter((r) => r.rentOverride === null).map((r) => r.id);
  const reached = await staysReachedFrom(tx, roomIds, from ?? today);
  const occupants = await occupantsFrom(
    tx,
    reached.map((s) => s.tenancyId),
    from ?? today,
  );
  return {
    stays: reached.length,
    tenants: new Set(occupants.map((o) => o.memberId)).size,
    roomsWithOwnRent: rooms.filter((r) => r.rentOverride !== null).map(({ id, name }) => ({ id, name })),
    today,
    defaultFrom: firstOfNextMonth(today),
    roomIds,
  };
}

/**
 * What a price change would reach, for the Room type page: whether to ask for
 * a date at all, the count on "Save and notify", and the rooms that keep
 * their own rent.
 */
export async function priceChangeImpact(actor: Actor, roomTypeId: string, from?: IsoDate, now: Date = new Date()): Promise<PriceChangeImpact> {
  return withOrg(scopeOf(actor), async (tx) => {
    const type = await loadType(tx, roomTypeId);
    assertCan(actor, "roomType.changePrice", type.kosId);
    const impact = await impactIn(tx, type, from ?? null, now);
    return {
      stays: impact.stays,
      tenants: impact.tenants,
      roomsWithOwnRent: impact.roomsWithOwnRent,
      today: impact.today,
      defaultFrom: impact.defaultFrom,
    };
  });
}

/**
 * A type's new price (spec section 5). New tenants pay it at once. Stays in
 * the type's rooms without their own rent get a `price_change` row from
 * `from` (today or later in the kos), and their tenants `price.changed`.
 * With no such stays, only the price changes and `from` isn't needed;
 * with some and no `from`: `Refused("date-needed")`.
 */
export async function changeRoomTypePrice(
  actor: Actor,
  roomTypeId: string,
  input: { price: number; from?: IsoDate },
  now: Date = new Date(),
): Promise<{ tenancyIds: string[]; notified: string[] }> {
  const newPrice = checkPrice(input.price, "price");
  return withOrg(scopeOf(actor), async (tx) => {
    const type = await loadType(tx, roomTypeId, { lock: true });
    assertCan(actor, "roomType.changePrice", type.kosId);
    if (type.archivedAt) throw new Refused("type-archived");
    const impact = await impactIn(tx, type, input.from ?? null, now);
    if (impact.stays > 0 && !input.from) throw new Refused("date-needed", { defaultFrom: maxDate(impact.defaultFrom, impact.today) });
    if (input.from) notBefore(input.from, impact.today);

    await tx.update(roomType).set({ price: newPrice }).where(eq(roomType.id, roomTypeId));
    if (impact.stays === 0) return { tenancyIds: [], notified: [] };
    const stays = await staysReachedFrom(tx, impact.roomIds, input.from!);
    return writeRentChanges(
      tx,
      { orgId: actor.orgId, memberId: actor.memberId },
      stays.map((s) => ({ ...s, kosId: type.kosId, amount: newPrice })),
      { from: input.from!, today: impact.today, reason: "price_change" },
    );
  });
}

/** Archives a type no active room uses (spec section 5). */
export async function archiveRoomType(actor: Actor, roomTypeId: string): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const type = await loadType(tx, roomTypeId, { lock: true });
    assertCan(actor, "roomType.archive", type.kosId);
    if (type.archivedAt) return;
    const [inUse] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(room)
      .where(and(eq(room.roomTypeId, roomTypeId), isNull(room.archivedAt)));
    if (inUse!.count > 0) throw new Refused("type-in-use", { rooms: inUse!.count });
    await tx.update(roomType).set({ archivedAt: new Date() }).where(eq(roomType.id, roomTypeId));
  });
}

/**
 * "{name} copy", or "{name} copy 2", 3 and on when that's taken (spec
 * section 13), shortened so it fits in 40 characters.
 */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? " copy" : ` copy ${n}`;
    const base = [...name].slice(0, ROOM_TYPE_NAME_MAX - suffix.length).join("").trimEnd();
    const candidate = `${base}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * Duplicate: a copy of the type in the same kos or another of the owner's,
 * named by `copyName()` against that kos's active types.
 */
export async function duplicateRoomType(actor: Actor, roomTypeId: string, targetKosId?: string): Promise<{ roomTypeId: string; name: string }> {
  return withOrg(scopeOf(actor), async (tx) => {
    const type = await loadType(tx, roomTypeId);
    assertCan(actor, "roomType.read", type.kosId);
    const kosId = targetKosId ?? type.kosId;
    assertCan(actor, "roomType.create", kosId);
    await loadKos(tx, kosId, { lock: true });
    const names = await tx
      .select({ name: roomType.name })
      .from(roomType)
      .where(and(eq(roomType.kosId, kosId), isNull(roomType.archivedAt)));
    const name = copyName(type.name, new Set(names.map((n) => n.name)));
    const [row] = await tx
      .insert(roomType)
      .values({
        orgId: actor.orgId,
        kosId,
        name,
        sizeLabel: type.sizeLabel,
        maxOccupants: type.maxOccupants,
        facilities: type.facilities,
        customFacilities: type.customFacilities,
        price: type.price,
      })
      .returning({ id: roomType.id });
    return { roomTypeId: row!.id, name };
  });
}

/** Active types of a kos with a room count, for the Room types list. Caretakers get no prices. */
export async function listRoomTypes(
  actor: Actor,
  kosId: string,
): Promise<{ id: string; name: string; sizeLabel: string | null; maxOccupants: number; facilities: FacilityKey[]; customFacilities: string[]; price: Rupiah | null; rooms: number }[]> {
  assertCan(actor, "roomType.read", kosId);
  const showPrice = actor.role !== "caretaker";
  return withOrg(scopeOf(actor), async (tx) => {
    const rows = await tx
      .select({
        id: roomType.id,
        name: roomType.name,
        sizeLabel: roomType.sizeLabel,
        maxOccupants: roomType.maxOccupants,
        facilities: roomType.facilities,
        customFacilities: roomType.customFacilities,
        price: roomType.price,
        rooms: sql<number>`count(${room.id})::int`,
      })
      .from(roomType)
      .leftJoin(room, and(eq(room.roomTypeId, roomType.id), eq(room.orgId, roomType.orgId), isNull(room.archivedAt)))
      .where(and(eq(roomType.kosId, kosId), isNull(roomType.archivedAt)))
      .groupBy(roomType.id)
      .orderBy(roomType.name);
    return rows.map((r) => ({ ...r, price: showPrice ? r.price : null }));
  });
}
