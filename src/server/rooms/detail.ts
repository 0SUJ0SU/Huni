import "server-only";
import { sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import type { KosTimeZone, Rupiah } from "@/i18n/format";
import type { FacilityKey, ManualRoomStatus, moveOutReason, moveOutStatus, moveRequestStatus } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan, NotAllowed, NotFound } from "../errors";
import { type Actor, can } from "../permissions/can";
import { roomPrice } from "./price";
import { availableFrom, type DateRun, isActiveOn, isUpcoming, type RoomStatus, roomStatus } from "./status";

export type OpenNotice = {
  id: string;
  status: (typeof moveOutStatus.enumValues)[number];
  lastDay: IsoDate;
  reason: (typeof moveOutReason.enumValues)[number] | null;
  sentAt: string;
  confirmedAt: string | null;
};

/** An approved move out of this room that hasn't happened yet. */
export type BookedMove = { requestId: string; toRoomId: string; toRoomName: string; moveOn: IsoDate };

export type LivingHere = {
  occupancyId: string;
  tenancyId: string;
  memberId: string;
  name: string;
  phone: string | null;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  /** Living here today, or moving in later. */
  state: "current" | "upcoming";
  /** A notice sent or confirmed and not withdrawn or cancelled. */
  notice: OpenNotice | null;
  move: BookedMove | null;
  /** The approved move that brings them in, for someone moving in from another room. */
  arrival: { requestId: string } | null;
};

export type WaitlistEntry = {
  requestId: string;
  status: (typeof moveRequestStatus.enumValues)[number];
  /** 1, 2, … in the order they asked. */
  place: number;
  memberId: string;
  name: string;
  withName: string | null;
  fromRoomId: string;
  fromRoomName: string;
  askedAt: string;
};

export type FinishedCheck = { id: string; kind: "move_in" | "move_out"; doneAt: string; name: string };

export type OpenTenantCode = { id: string; code: string; moveInOn: IsoDate; expiresAt: string };

export type RoomDetail = {
  id: string;
  name: string;
  groupLabel: string | null;
  kosId: string;
  kosName: string;
  timeZone: KosTimeZone;
  today: IsoDate;
  manualStatus: ManualRoomStatus;
  status: RoomStatus;
  archived: boolean;
  /** The kos's date it was archived on. */
  archivedOn: IsoDate | null;
  type: {
    id: string;
    name: string;
    sizeLabel: string | null;
    maxOccupants: number;
    facilities: FacilityKey[];
    customFacilities: string[];
    archived: boolean;
  };
  /** The price for new tenants: the room's own rent when it has one. Null for caretakers. */
  price: Rupiah | null;
  /** The room's own rent. Null for caretakers and for rooms that follow their type. */
  ownRent: Rupiah | null;
  /** The type's price for new tenants. Null for caretakers. */
  typePrice: Rupiah | null;
  occupants: LivingHere[];
  availableFrom: IsoDate | null;
  /** Owners only: open tenant codes, and how many more could be made today. */
  openCodes: OpenTenantCode[];
  codesLeft: number;
  /** Owners only. */
  waitlist: WaitlistEntry[];
  checks: FinishedCheck[];
  /** Archiving needs no one living here or moving in. */
  empty: boolean;
};

type Raw = {
  id: string;
  name: string;
  groupLabel: string | null;
  kosId: string;
  kosName: string;
  timeZone: KosTimeZone;
  today: IsoDate;
  status: ManualRoomStatus;
  archived: boolean;
  archivedOn: IsoDate | null;
  rentOverride: number | null;
  type: RoomDetail["type"] & { price: number };
  stays: DateRun[];
  occupants: Omit<LivingHere, "state">[];
  openCodes: OpenTenantCode[];
  waitlist: Omit<WaitlistEntry, "place">[];
  checks: FinishedCheck[];
};

/** Turns the query's row into the page. Pure, for the unit tests. */
export function shapeRoomDetail(raw: Raw, show: { money: boolean; manage: boolean }): RoomDetail {
  const { today } = raw;
  const occupants: LivingHere[] = raw.occupants
    .map((o) => ({ ...o, state: isUpcoming(o, today) ? ("upcoming" as const) : ("current" as const) }))
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.name.localeCompare(b.name));
  // Leaving occupants don't hold a place for a code dated after they go, so only open-ended ones count.
  const staying = occupants.filter((o) => o.endsOn === null).length;
  const price = roomPrice({ rentOverride: raw.rentOverride as Rupiah | null }, { price: raw.type.price as Rupiah });
  return {
    id: raw.id,
    name: raw.name,
    groupLabel: raw.groupLabel,
    kosId: raw.kosId,
    kosName: raw.kosName,
    timeZone: raw.timeZone,
    today,
    manualStatus: raw.status,
    status: roomStatus(raw, raw.stays, raw.openCodes, today),
    archived: raw.archived,
    archivedOn: raw.archivedOn,
    type: {
      id: raw.type.id,
      name: raw.type.name,
      sizeLabel: raw.type.sizeLabel,
      maxOccupants: raw.type.maxOccupants,
      facilities: raw.type.facilities,
      customFacilities: raw.type.customFacilities,
      archived: raw.type.archived,
    },
    price: show.money ? price : null,
    ownRent: show.money ? (raw.rentOverride as Rupiah | null) : null,
    typePrice: show.money ? (raw.type.price as Rupiah) : null,
    occupants,
    availableFrom: availableFrom(occupants),
    openCodes: show.manage ? raw.openCodes : [],
    codesLeft: show.manage && !raw.archived ? Math.max(0, raw.type.maxOccupants - staying - raw.openCodes.length) : 0,
    waitlist: show.manage ? raw.waitlist.map((w, i) => ({ ...w, place: i + 1 })) : [],
    checks: raw.checks,
    empty: !raw.stays.some((s) => isActiveOn(s, today) || isUpcoming(s, today)),
  };
}

/**
 * Room detail for owners and caretakers, in one statement. Caretakers get the
 * people and checks, no prices, codes or waitlist. Tenants have their own room
 * page.
 */
export async function roomDetail(actor: Actor, roomId: string, now: Date = new Date()): Promise<RoomDetail> {
  if (actor.role === "tenant") throw new NotAllowed("room.read");
  const at = now.toISOString();
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<Raw>(sql`
      with r as (
        select r.*, k.name as kos_name, k.timezone, (${at}::timestamptz at time zone k.timezone::text)::date as today
          from room r join kos k on k.id = r.kos_id where r.id = ${roomId}
      )
      select r.id, r.name, r.group_label as "groupLabel", r.kos_id as "kosId", r.kos_name as "kosName",
        r.timezone as "timeZone", r.today::text as "today", r.status, r.archived_at is not null as "archived",
        (r.archived_at at time zone r.timezone::text)::date::text as "archivedOn",
        r.rent_override::int as "rentOverride",
        json_build_object('id', t.id, 'name', t.name, 'sizeLabel', t.size_label, 'maxOccupants', t.max_occupants,
          'facilities', t.facilities, 'customFacilities', t.custom_facilities, 'price', t.price,
          'archived', t.archived_at is not null) as "type",
        coalesce((
          select json_agg(json_build_object('startsOn', te.starts_on, 'endsOn', te.ends_on))
            from tenancy te where te.room_id = r.id and (te.ends_on is null or te.ends_on >= r.today)
        ), '[]'::json) as "stays",
        coalesce((
          select json_agg(json_build_object(
            'occupancyId', o.id, 'tenancyId', o.tenancy_id, 'memberId', o.member_id, 'name', p.display_name, 'phone', p.phone,
            'startsOn', o.starts_on, 'endsOn', o.ends_on,
            'notice', (
              select json_build_object('id', n.id, 'status', n.status, 'lastDay', n.last_day, 'reason', n.reason,
                       'sentAt', n.created_at, 'confirmedAt', n.confirmed_at)
                from move_out_notice n where n.occupancy_id = o.id and n.status in ('sent', 'confirmed')
            ),
            'move', (
              select json_build_object('requestId', m.id, 'toRoomId', m.to_room_id, 'toRoomName', tr.name, 'moveOn', m.move_on)
                from move_request m join room tr on tr.id = m.to_room_id
               where m.status = 'approved' and m.move_on > r.today and m.from_room_id = r.id
                 and o.member_id in (m.member_id, m.with_member_id)
               limit 1
            ),
            'arrival', (
              select json_build_object('requestId', m.id)
                from move_request m
               where m.status = 'approved' and m.to_room_id = r.id and m.move_on = o.starts_on
                 and o.member_id in (m.member_id, m.with_member_id)
               limit 1
            )))
            from occupancy o join member_profile p on p.member_id = o.member_id
           where o.room_id = r.id and (o.ends_on is null or o.ends_on >= r.today)
        ), '[]'::json) as "occupants",
        coalesce((
          select json_agg(json_build_object('id', i.id, 'code', i.code, 'moveInOn', i.move_in_on, 'expiresAt', i.expires_at) order by i.created_at)
            from invite_code i
           where i.room_id = r.id and i.used_at is null and i.revoked_at is null and i.expires_at > ${at}::timestamptz
        ), '[]'::json) as "openCodes",
        coalesce((
          select json_agg(json_build_object('requestId', m.id, 'status', m.status, 'memberId', m.member_id, 'name', p.display_name,
                   'withName', wp.display_name, 'fromRoomId', m.from_room_id, 'fromRoomName', fr.name, 'askedAt', m.created_at)
                   order by m.position)
            from move_request m
            join member_profile p on p.member_id = m.member_id
            left join member_profile wp on wp.member_id = m.with_member_id
            join room fr on fr.id = m.from_room_id
           where m.to_room_id = r.id and m.status in ('waiting', 'pending')
        ), '[]'::json) as "waitlist",
        coalesce((
          select json_agg(json_build_object('id', c.id, 'kind', c.kind, 'doneAt', c.done_at, 'name', p.display_name) order by c.done_at desc)
            from condition_check c
            join occupancy o on o.id = c.occupancy_id
            join member_profile p on p.member_id = o.member_id
           where c.room_id = r.id and c.done_at is not null
        ), '[]'::json) as "checks"
      from r join room_type t on t.id = r.room_type_id`);
    return rows[0];
  });
  if (!raw) throw new NotFound("room");
  assertCan(actor, "room.read", raw.kosId, { roomId });
  return shapeRoomDetail(raw, {
    money: actor.role === "owner",
    manage: can(actor, "invite.tenant.create", raw.kosId) || can(actor, "moveRequest.decide", raw.kosId),
  });
}
