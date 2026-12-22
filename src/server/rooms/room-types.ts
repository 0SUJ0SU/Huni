import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { firstOfNextMonth, type IsoDate, maxDate } from "@/lib/dates";
import type { Rupiah } from "@/i18n/format";
import { FACILITY_KEYS, type FacilityKey, kos, room, roomType } from "../db/schema/huni";
import { isViolation } from "../db/errors";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotFound, Refused } from "../errors";
import { invalid, notBefore, optionalText, price as checkPrice, requiredText } from "../input";
import { kosToday, loadKos } from "../kos/load";
import type { Actor } from "../permissions/can";
import { occupantsFrom, staysReachedFrom, writeRentChanges } from "./rent-change";
import { sharedRoomsFrom } from "./shared";

import { CUSTOM_FACILITIES_MAX, CUSTOM_FACILITY_MAX, ROOM_TYPE_NAME_MAX, ROOM_TYPE_SIZE_MAX } from "./type-limits";

export { CUSTOM_FACILITIES_MAX, CUSTOM_FACILITY_MAX, ROOM_TYPE_NAME_MAX, ROOM_TYPE_SIZE_MAX };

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

/** Lowering max occupants is refused, naming the room, while a room of the type has two people at once from today on. */
async function writeDetails(tx: OrgTx, type: RoomTypeRow, details: ReturnType<typeof checkDetails>, now: Date): Promise<void> {
  if (details.maxOccupants < type.maxOccupants) {
    const today = kosToday(await loadKos(tx, type.kosId), now);
    const [shared] = await sharedRoomsFrom(tx, { roomTypeId: type.id }, today);
    if (shared) throw new Refused("type-has-shared-room", { roomId: shared.id, room: shared.name });
  }
  await uniqueName(details.name, () => tx.update(roomType).set(details).where(eq(roomType.id, type.id)));
}

/**
 * Name, size, max occupants and facilities. The price has its own writer.
 * Lowering max occupants to 1 is refused, naming the room, while a room of the
 * type has two people at once from today on.
 */
export async function updateRoomType(actor: Actor, roomTypeId: string, input: RoomTypeDetails, now: Date = new Date()): Promise<void> {
  const details = checkDetails(input);
  await withOrg(scopeOf(actor), async (tx) => {
    const type = await loadType(tx, roomTypeId, { lock: true });
    assertCan(actor, "roomType.update", type.kosId);
    if (type.archivedAt) throw new Refused("type-archived");
    await writeDetails(tx, type, details, now);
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

type PriceInput = { price: number; from?: IsoDate };
type RentChanges = { tenancyIds: string[]; notified: string[] };

async function writePrice(tx: OrgTx, actor: Actor, type: RoomTypeRow, newPrice: Rupiah, from: IsoDate | undefined, now: Date): Promise<RentChanges> {
  const impact = await impactIn(tx, type, from ?? null, now);
  if (impact.stays > 0 && !from) throw new Refused("date-needed", { defaultFrom: maxDate(impact.defaultFrom, impact.today) });
  if (from) notBefore(from, impact.today);

  await tx.update(roomType).set({ price: newPrice }).where(eq(roomType.id, type.id));
  if (impact.stays === 0) return { tenancyIds: [], notified: [] };
  const stays = await staysReachedFrom(tx, impact.roomIds, from!);
  return writeRentChanges(
    tx,
    { orgId: actor.orgId, memberId: actor.memberId },
    stays.map((s) => ({ ...s, kosId: type.kosId, amount: newPrice })),
    { from: from!, today: impact.today, reason: "price_change" },
  );
}

/**
 * New tenants pay the new price at once. Stays in the type's rooms without
 * their own rent get a `price_change` row from `from`, which must be today or
 * later in the kos, and their tenants get `price.changed`. With no such stays
 * only the price changes and `from` isn't needed. With some and no `from`, it's
 * `Refused("date-needed")`.
 */
export async function changeRoomTypePrice(actor: Actor, roomTypeId: string, input: PriceInput, now: Date = new Date()): Promise<RentChanges> {
  const newPrice = checkPrice(input.price, "price");
  return withOrg(scopeOf(actor), async (tx) => {
    const type = await loadType(tx, roomTypeId, { lock: true });
    assertCan(actor, "roomType.changePrice", type.kosId);
    if (type.archivedAt) throw new Refused("type-archived");
    return writePrice(tx, actor, type, newPrice, input.from, now);
  });
}

/**
 * The Room type page's Save: the details, and the price when it differs, in
 * one step. A refused price leaves the details unsaved too, so the form never
 * shows half of what was typed as saved.
 */
export async function saveRoomType(
  actor: Actor,
  roomTypeId: string,
  input: RoomTypeDetails & { price: number; from?: IsoDate },
  now: Date = new Date(),
): Promise<RentChanges> {
  const details = checkDetails(input);
  const newPrice = checkPrice(input.price, "price");
  return withOrg(scopeOf(actor), async (tx) => {
    const type = await loadType(tx, roomTypeId, { lock: true });
    assertCan(actor, "roomType.update", type.kosId);
    if (type.archivedAt) throw new Refused("type-archived");
    await writeDetails(tx, type, details, now);
    if (newPrice === type.price) return { tenancyIds: [], notified: [] };
    assertCan(actor, "roomType.changePrice", type.kosId);
    return writePrice(tx, actor, type, newPrice, input.from, now);
  });
}

/** Refused while an active room uses the type. */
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
 * "{name} copy", then "{name} copy 2", 3 and on when that's taken, shortened to
 * fit in 40 characters.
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

/** A price change that hasn't reached current tenants yet: what they'll pay and from when. */
export type PendingPriceChange = { amount: Rupiah; fromDate: IsoDate };

/**
 * The latest `price_change` row not yet in effect on a stay in one of the
 * type's rooms that follow its price. A second change replaces the first's
 * rows, so they all carry the same amount and date.
 */
const pendingChangeOf = (typeId: unknown, at: string) => sql<PendingPriceChange | null>`(
  select json_build_object('amount', tr.amount, 'fromDate', tr.from_date)
    from tenancy_rent tr
    join tenancy te on te.id = tr.tenancy_id
    join room r on r.id = te.room_id
    join kos k on k.id = r.kos_id
   where r.room_type_id = ${typeId} and r.rent_override is null and tr.reason = 'price_change'
     and tr.from_date > (${at}::timestamptz at time zone k.timezone::text)::date
   order by tr.from_date desc, tr.created_at desc
   limit 1)`;

export type RoomTypeListItem = {
  id: string;
  name: string;
  sizeLabel: string | null;
  maxOccupants: number;
  facilities: FacilityKey[];
  customFacilities: string[];
  price: Rupiah | null;
  rooms: number;
  pendingChange: PendingPriceChange | null;
};

/**
 * Active types of a kos with a room count, for the Room types list, in one
 * statement. Caretakers get no prices and no pending change.
 */
export async function listRoomTypes(actor: Actor, kosId: string, now: Date = new Date()): Promise<RoomTypeListItem[]> {
  assertCan(actor, "roomType.read", kosId);
  const showPrice = actor.role !== "caretaker";
  const at = now.toISOString();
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
        pendingChange: pendingChangeOf(roomType.id, at),
      })
      .from(roomType)
      .leftJoin(room, and(eq(room.roomTypeId, roomType.id), eq(room.orgId, roomType.orgId), isNull(room.archivedAt)))
      .where(and(eq(roomType.kosId, kosId), isNull(roomType.archivedAt)))
      .groupBy(roomType.id)
      .orderBy(roomType.name);
    return rows.map((r) => ({ ...r, price: showPrice ? r.price : null, pendingChange: showPrice ? r.pendingChange : null }));
  });
}

export type RoomTypeDetail = Omit<RoomTypeListItem, "rooms"> & {
  kosId: string;
  kosName: string;
  archived: boolean;
  /** Active rooms of the type. `ownRent` is null for rooms that follow the type's price, and for caretakers. */
  rooms: { id: string; name: string; ownRent: Rupiah | null }[];
};

/** The Room type page, in one statement. Archived types can be read too. */
export async function roomTypeDetail(actor: Actor, roomTypeId: string, now: Date = new Date()): Promise<RoomTypeDetail> {
  const showPrice = actor.role !== "caretaker";
  const at = now.toISOString();
  const row = await withOrg(scopeOf(actor), async (tx) => {
    const [found] = await tx
      .select({
        id: roomType.id,
        kosId: roomType.kosId,
        kosName: kos.name,
        name: roomType.name,
        sizeLabel: roomType.sizeLabel,
        maxOccupants: roomType.maxOccupants,
        facilities: roomType.facilities,
        customFacilities: roomType.customFacilities,
        price: roomType.price,
        archivedAt: roomType.archivedAt,
        pendingChange: pendingChangeOf(roomType.id, at),
        rooms: sql<{ id: string; name: string; ownRent: Rupiah | null }[]>`coalesce((
          select json_agg(json_build_object('id', r.id, 'name', r.name, 'ownRent', r.rent_override))
            from room r where r.room_type_id = ${roomType.id} and r.archived_at is null
        ), '[]'::json)`,
      })
      .from(roomType)
      .innerJoin(kos, and(eq(kos.id, roomType.kosId), eq(kos.orgId, roomType.orgId)))
      .where(eq(roomType.id, roomTypeId));
    return found;
  });
  if (!row) throw new NotFound("roomType");
  assertCan(actor, "roomType.read", row.kosId);
  const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const { archivedAt, ...rest } = row;
  return {
    ...rest,
    archived: archivedAt !== null,
    price: showPrice ? row.price : null,
    pendingChange: showPrice ? row.pendingChange : null,
    rooms: row.rooms.map((r) => ({ ...r, ownRent: showPrice ? r.ownRent : null })).sort((a, b) => byName.compare(a.name, b.name)),
  };
}
