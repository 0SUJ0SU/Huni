import "server-only";
import { sql } from "drizzle-orm";
import type { KosTimeZone, Rupiah } from "@/i18n/format";
import { type IsoDate, maxDate } from "@/lib/dates";
import type { FacilityKey, ManualRoomStatus } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan, NotAllowed, NotFound } from "../errors";
import { type Actor, can } from "../permissions/can";
import { freeFromSql } from "../stays/read";
import type { FinishedCheck } from "./detail";
import { type RentRow, rentOn, roomPrice } from "./price";
import { type DateRun, type RoomStatus, roomStatus } from "./status";

/**
 * How a room shows to a tenant who might want it: free now, free from a day,
 * or its status when neither can be said (someone lives there with no last
 * day, a code is open, the owner holds it, it's under repair).
 */
export type Availability = { kind: "free" } | { kind: "from"; date: IsoDate } | { kind: "status"; status: Exclude<RoomStatus, "vacant"> };

type RawAvailability = { status: ManualRoomStatus; stays: DateRun[]; openInvites: number; freeFrom: IsoDate | null };

/** Pure. `freeFrom` is the first day a new stay could start, from `freeFromSql()`. */
export function availabilityOf(raw: RawAvailability, today: IsoDate): Availability {
  const status = roomStatus(raw, raw.stays, Array.from({ length: raw.openInvites }), today);
  if (status === "vacant") return { kind: "free" };
  if (raw.freeFrom !== null && raw.freeFrom > today) return { kind: "from", date: raw.freeFrom };
  return { kind: "status", status };
}

/** Asking for a room that's taken today joins its waitlist, as createMoveRequest() decides it. */
const waitsFor = (freeFrom: IsoDate | null, today: IsoDate) => freeFrom === null || freeFrom > today;

export type BrowseRoom = {
  id: string;
  name: string;
  /** The room they live in or will move into. */
  yours: boolean;
  availability: Availability;
  /** Its own rent, when it isn't the type's price. */
  ownRent: Rupiah | null;
};

export type BrowseType = {
  id: string;
  name: string;
  sizeLabel: string | null;
  facilities: FacilityKey[];
  customFacilities: string[];
  /** For new tenants. */
  price: Rupiah;
  /** Your room first, then by name. Before move-in, your room alone. */
  rooms: BrowseRoom[];
};

export type KosRooms = {
  kosName: string;
  address: string;
  today: IsoDate;
  yourRoom: { id: string; name: string; typeName: string } | null;
  /** Active types, cheapest first. */
  types: BrowseType[];
};

type RawRoom = RawAvailability & { id: string; name: string; typeId: string; rentOverride: number | null };
type RawKos = {
  kosName: string;
  address: string;
  today: IsoDate;
  types: (Omit<BrowseType, "rooms" | "price"> & { price: number })[];
  rooms: RawRoom[];
};

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Pure, for the unit tests. `browse` is whether they may see rooms other than their own. */
export function shapeKosRooms(raw: RawKos, yourRoomId: string | null, browse: boolean): KosRooms {
  const visible = raw.rooms.filter((r) => browse || r.id === yourRoomId);
  const types = raw.types
    .map((t) => ({
      ...t,
      price: t.price as Rupiah,
      rooms: visible
        .filter((r) => r.typeId === t.id)
        .map((r) => ({
          id: r.id,
          name: r.name,
          yours: r.id === yourRoomId,
          availability: availabilityOf(r, raw.today),
          ownRent: r.rentOverride === null || r.rentOverride === t.price ? null : (r.rentOverride as Rupiah),
        }))
        .sort((a, b) => Number(b.yours) - Number(a.yours) || byName.compare(a.name, b.name)),
    }))
    .sort((a, b) => a.price - b.price || byName.compare(a.name, b.name));
  const type = types.find((t) => t.rooms.some((r) => r.yours));
  const yours = type?.rooms.find((r) => r.yours);
  return {
    kosName: raw.kosName,
    address: raw.address,
    today: raw.today,
    yourRoom: type && yours ? { id: yours.id, name: yours.name, typeName: type.name } : null,
    types,
  };
}

const staysJson = (today: ReturnType<typeof sql>) => sql`coalesce((
  select json_agg(json_build_object('startsOn', te.starts_on, 'endsOn', te.ends_on))
    from tenancy te where te.room_id = r.id and (te.ends_on is null or te.ends_on >= ${today})), '[]'::json)`;

const openInvites = (at: string) => sql`(select count(*)::int from invite_code i
  where i.room_id = r.id and i.used_at is null and i.revoked_at is null and i.expires_at > ${at}::timestamptz)`;

/**
 * The Kos tab's Rooms for the signed-in tenant, in one statement: every type
 * with its price, and which rooms are free or when. Never who lives in them.
 * Someone who hasn't moved in yet sees the types and their own room.
 */
export async function kosRooms(actor: Actor, now: Date = new Date()): Promise<KosRooms> {
  const kosId = actor.role === "tenant" ? actor.tenantKosId : null;
  if (!kosId) throw new NotAllowed("roomType.read");
  assertCan(actor, "roomType.read", kosId);
  const at = now.toISOString();
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<RawKos>(sql`
      with k as (select *, (${at}::timestamptz at time zone timezone::text)::date as today from kos where id = ${kosId})
      select k.name as "kosName", k.address, k.today::text as "today",
        coalesce((
          select json_agg(json_build_object('id', t.id, 'name', t.name, 'sizeLabel', t.size_label, 'facilities', t.facilities,
                   'customFacilities', t.custom_facilities, 'price', t.price))
            from room_type t where t.kos_id = k.id and t.archived_at is null
        ), '[]'::json) as "types",
        coalesce((
          select json_agg(json_build_object('id', r.id, 'name', r.name, 'typeId', r.room_type_id, 'status', r.status,
                   'rentOverride', r.rent_override, 'stays', ${staysJson(sql`k.today`)}, 'openInvites', ${openInvites(at)},
                   'freeFrom', ${freeFromSql(at, sql`k.today`)}))
            from room r where r.kos_id = k.id and r.archived_at is null
        ), '[]'::json) as "rooms"
      from k`);
    return rows[0];
  });
  if (!raw) throw new NotFound("kos");
  return shapeKosRooms(raw, actor.tenantRoomId, can(actor, "room.browse", kosId));
}

/** An open move request the tenant is part of, as the one asking or the one moving with them. */
export type OwnRequest = {
  id: string;
  status: "waiting" | "pending" | "approved";
  toRoomId: string;
  toRoomName: string;
  /** False when their roommate asked. Only the one who asked can withdraw it. */
  mine: boolean;
  /** The other person moving. */
  otherName: string | null;
  /** Their place among everyone waiting for the room or pending on it, from 1. */
  place: number;
  askedAt: string;
  moveOn: IsoDate | null;
};

export type TenantRoomDetail = {
  id: string;
  name: string;
  groupLabel: string | null;
  timeZone: KosTimeZone;
  today: IsoDate;
  yours: boolean;
  type: { id: string; name: string; sizeLabel: string | null; maxOccupants: number; facilities: FacilityKey[]; customFacilities: string[] };
  /** For new tenants, which a move pays. For their own room, what their stay pays. */
  price: Rupiah;
  availability: Availability;
  /** Asking joins the waitlist, since the room is taken today. */
  waitlist: boolean;
  /** The room they'd move from, with their rent there. */
  from: { id: string; name: string; rent: Rupiah | null } | null;
  /** Who could move too: the other person in their stay, while neither has a last day. */
  roommate: { memberId: string; name: string } | null;
  /** Their one open request, for this room or another. */
  request: OwnRequest | null;
  /** They've sent a notice or have a last day, so they can't ask to move. */
  leaving: boolean;
  /** Finished checks of their own stay. Their own room only. */
  checks: Omit<FinishedCheck, "name">[];
};

type RawDetail = RawAvailability & {
  id: string;
  name: string;
  groupLabel: string | null;
  kosId: string;
  timeZone: KosTimeZone;
  today: IsoDate;
  archived: boolean;
  rentOverride: number | null;
  type: TenantRoomDetail["type"] & { price: number };
  own: { roomId: string; roomName: string; startsOn: IsoDate; endsOn: IsoDate | null; noticed: boolean; rents: RentRow[] };
  roommate: { memberId: string; name: string } | null;
  request: OwnRequest | null;
  checks: Omit<FinishedCheck, "name">[];
};

/**
 * One room for a tenant (RoomDetail, MoveRequestSent), in one statement: any
 * active room of their kos once they live there, their own before that.
 * Nothing about the people in it, except the one they share with.
 */
export async function tenantRoomDetail(actor: Actor, roomId: string, now: Date = new Date()): Promise<TenantRoomDetail> {
  if (actor.role !== "tenant" || !actor.tenancyId) throw new NotAllowed("room.browse");
  const at = now.toISOString();
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<RawDetail>(sql`
      with r as (
        select r.*, k.timezone, (${at}::timestamptz at time zone k.timezone::text)::date as today
          from room r join kos k on k.id = r.kos_id where r.id = ${roomId}
      ), o as (
        select o.*, own.name as room_name from occupancy o join room own on own.id = o.room_id
         where o.tenancy_id = ${actor.tenancyId} and o.member_id = ${actor.memberId}
         order by o.starts_on desc limit 1
      )
      select r.id, r.name, r.group_label as "groupLabel", r.kos_id as "kosId", r.timezone as "timeZone", r.today::text as "today",
        r.archived_at is not null as "archived", r.status, r.rent_override::int as "rentOverride",
        ${staysJson(sql`r.today`)} as "stays", ${openInvites(at)} as "openInvites", ${freeFromSql(at, sql`r.today`)} as "freeFrom",
        json_build_object('id', t.id, 'name', t.name, 'sizeLabel', t.size_label, 'maxOccupants', t.max_occupants,
          'facilities', t.facilities, 'customFacilities', t.custom_facilities, 'price', t.price) as "type",
        json_build_object('roomId', o.room_id, 'roomName', o.room_name, 'startsOn', o.starts_on, 'endsOn', o.ends_on,
          'noticed', exists (select 1 from move_out_notice n where n.occupancy_id = o.id and n.status in ('sent', 'confirmed')),
          'rents', (select json_agg(json_build_object('fromDate', tr.from_date, 'amount', tr.amount)) from tenancy_rent tr where tr.tenancy_id = o.tenancy_id)
        ) as "own",
        (
          select json_build_object('memberId', m.member_id, 'name', p.display_name)
            from occupancy m join member_profile p on p.member_id = m.member_id
           where m.tenancy_id = o.tenancy_id and m.member_id <> o.member_id and m.ends_on is null
           limit 1
        ) as "roommate",
        (
          select json_build_object('id', q.id, 'status', q.status, 'toRoomId', q.to_room_id, 'toRoomName', tr.name,
                   'mine', q.member_id = o.member_id, 'otherName', p.display_name, 'askedAt', q.created_at, 'moveOn', q.move_on,
                   'place', (select count(*) from move_request w
                              where w.to_room_id = q.to_room_id and w.status in ('waiting', 'pending') and w.position <= q.position))
            from move_request q
            join room tr on tr.id = q.to_room_id
            left join member_profile p on p.member_id = case when q.member_id = o.member_id then q.with_member_id else q.member_id end
           where o.member_id in (q.member_id, q.with_member_id)
             and (q.status in ('waiting', 'pending') or (q.status = 'approved' and q.move_on > r.today))
           order by q.created_at desc limit 1
        ) as "request",
        coalesce((
          select json_agg(json_build_object('id', c.id, 'kind', c.kind, 'doneAt', c.done_at) order by c.done_at desc)
            from condition_check c where c.room_id = r.id and c.tenancy_id = o.tenancy_id and c.done_at is not null
        ), '[]'::json) as "checks"
      from r join room_type t on t.id = r.room_type_id cross join o`);
    return rows[0];
  });
  if (!raw) throw new NotFound("room");
  const yours = raw.id === actor.tenantRoomId;
  assertCan(actor, yours ? "room.read" : "room.browse", raw.kosId, { roomId });
  if (raw.archived) throw new NotFound("room");

  const { price, ...type } = raw.type;
  const rent = rentOn(raw.own.rents, maxDate(raw.today, raw.own.startsOn));
  const forNew = roomPrice({ rentOverride: raw.rentOverride as Rupiah | null }, { price: price as Rupiah });
  return {
    id: raw.id,
    name: raw.name,
    groupLabel: raw.groupLabel,
    timeZone: raw.timeZone,
    today: raw.today,
    yours,
    type,
    price: yours ? (rent ?? forNew) : forNew,
    availability: availabilityOf(raw, raw.today),
    waitlist: waitsFor(raw.freeFrom, raw.today),
    from: yours ? null : { id: raw.own.roomId, name: raw.own.roomName, rent },
    roommate: raw.own.endsOn === null ? raw.roommate : null,
    request: raw.request,
    leaving: raw.own.endsOn !== null || raw.own.noticed,
    checks: raw.checks,
  };
}
