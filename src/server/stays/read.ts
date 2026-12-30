import "server-only";
import { type SQL, sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import type { KosTimeZone, Rupiah } from "@/i18n/format";
import type { moveOutReason, moveOutStatus, moveRequestStatus } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan, NotAllowed, NotFound } from "../errors";
import type { Actor } from "../permissions/can";

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

/**
 * The first day a new stay could start in room `r`, today or later, as
 * roomTakenFrom() decides it: null while any stay there has no end or a tenant
 * code is open, since then no date is free yet.
 */
export const freeFromSql = (at: string, today: SQL) => sql`
  case
    when exists (select 1 from tenancy te where te.room_id = r.id and te.ends_on is null)
      or exists (select 1 from invite_code i where i.room_id = r.id and i.kind = 'tenant' and i.used_at is null
                   and i.revoked_at is null and i.expires_at > ${at}::timestamptz)
    then null
    else greatest(${today}, coalesce((select max(te.ends_on) + 1 from tenancy te where te.room_id = r.id), ${today}))::text
  end`;

/**
 * What holds a room today. "vacant" is free now, "upcoming" is someone booked
 * to move in, "code" an open tenant code. "reserved" and "maintenance" are the
 * owner's own setting, which someone living there or booked hides.
 */
export type RoomNow = "vacant" | "occupied" | "upcoming" | "code" | "reserved" | "maintenance";

const roomNowSql = (at: string, today: SQL) => sql`
  case
    when exists (select 1 from tenancy te where te.room_id = r.id and te.starts_on <= ${today} and (te.ends_on is null or te.ends_on >= ${today})) then 'occupied'
    when exists (select 1 from tenancy te where te.room_id = r.id and te.starts_on > ${today}) then 'upcoming'
    when r.status <> 'vacant' then r.status::text
    when exists (select 1 from invite_code i where i.room_id = r.id and i.kind = 'tenant' and i.used_at is null
                   and i.revoked_at is null and i.expires_at > ${at}::timestamptz) then 'code'
    else 'vacant'
  end`;

export type MoveRequestDetail = {
  id: string;
  status: (typeof moveRequestStatus.enumValues)[number];
  kosId: string;
  timeZone: KosTimeZone;
  today: IsoDate;
  memberId: string;
  name: string;
  withName: string | null;
  fromRoomId: string;
  fromRoomName: string;
  /** When the one asking moved into the room they're leaving. Null once they've left it. */
  since: IsoDate | null;
  toRoomId: string;
  toRoomName: string;
  toTypeName: string;
  /** The room's price for new tenants, which a move pays. */
  price: Rupiah;
  /** The first day the room is free for them, today or later. Null while it has no free date. */
  freeFrom: IsoDate | null;
  toRoomNow: RoomNow;
  askedAt: string;
  moveOn: IsoDate | null;
};

/** One move request, for the owner deciding it (OwnerMoveRequest). */
export async function moveRequestDetail(actor: Actor, requestId: string, now: Date = new Date()): Promise<MoveRequestDetail> {
  if (actor.role !== "owner") throw new NotAllowed("moveRequest.decide");
  const at = now.toISOString();
  const row = await withOrg(scopeOf(actor), async (tx) => {
    const { rows } = await tx.execute<MoveRequestDetail>(sql`
      with m as (
        select m.*, k.timezone, (${at}::timestamptz at time zone k.timezone::text)::date as today
          from move_request m join kos k on k.id = m.kos_id where m.id = ${requestId}
      )
      select m.id, m.status, m.kos_id as "kosId", m.timezone as "timeZone", m.today::text as "today",
        m.member_id as "memberId", p.display_name as "name", wp.display_name as "withName",
        m.from_room_id as "fromRoomId", fr.name as "fromRoomName",
        (select o.starts_on::text from occupancy o
          where o.member_id = m.member_id and o.room_id = m.from_room_id and (o.ends_on is null or o.ends_on >= m.today)
          order by o.starts_on desc limit 1) as "since",
        r.id as "toRoomId", r.name as "toRoomName", t.name as "toTypeName", coalesce(r.rent_override, t.price)::int as "price",
        ${freeFromSql(at, sql`m.today`)} as "freeFrom", ${roomNowSql(at, sql`m.today`)} as "toRoomNow",
        m.created_at as "askedAt", m.move_on::text as "moveOn"
      from m
      join member_profile p on p.member_id = m.member_id
      left join member_profile wp on wp.member_id = m.with_member_id
      join room fr on fr.id = m.from_room_id
      join room r on r.id = m.to_room_id
      join room_type t on t.id = r.room_type_id`);
    return rows[0];
  });
  if (!row) throw new NotFound("moveRequest");
  assertCan(actor, "moveRequest.decide", row.kosId);
  return row;
}

export type NoticeDetail = {
  id: string;
  status: (typeof moveOutStatus.enumValues)[number];
  lastDay: IsoDate;
  reason: (typeof moveOutReason.enumValues)[number] | null;
  sentAt: string;
  confirmedAt: string | null;
  kosId: string;
  timeZone: KosTimeZone;
  today: IsoDate;
  memberId: string;
  name: string;
  /** The occupancy's first day: the earliest last day the owner can pick. */
  startsOn: IsoDate;
  roomId: string;
  roomName: string;
  /** Others in the same stay, with their last day, or null while they stay on. */
  mates: { name: string; endsOn: IsoDate | null }[];
  /** People on the room's waitlist, who hear when the stay ends. */
  waitingPeople: number;
  occupancyId: string;
  /** To warn when another last day would stop an open invite code from working. */
  openCodes: { id: string; moveInOn: IsoDate }[];
  maxOccupants: number;
  occupants: { occupancyId: string; tenancyId: string; startsOn: IsoDate; endsOn: IsoDate | null }[];
};

/** One move-out notice, for the owner confirming or cancelling it (OwnerMoveOutNotice). */
export async function noticeDetail(actor: Actor, noticeId: string, now: Date = new Date()): Promise<NoticeDetail> {
  if (actor.role !== "owner") throw new NotAllowed("moveOut.confirm");
  const at = now.toISOString();
  const row = await withOrg(scopeOf(actor), async (tx) => {
    const { rows } = await tx.execute<NoticeDetail>(sql`
      select n.id, n.status, n.last_day::text as "lastDay", n.reason, n.created_at as "sentAt", n.confirmed_at as "confirmedAt",
        r.kos_id as "kosId", k.timezone as "timeZone", (${at}::timestamptz at time zone k.timezone::text)::date::text as "today",
        n.member_id as "memberId", p.display_name as "name", o.starts_on::text as "startsOn", r.id as "roomId", r.name as "roomName",
        coalesce((
          select json_agg(json_build_object('name', mp.display_name, 'endsOn', mo.ends_on) order by mo.starts_on)
            from occupancy mo join member_profile mp on mp.member_id = mo.member_id
           where mo.tenancy_id = o.tenancy_id and mo.id <> o.id
        ), '[]'::json) as "mates",
        (select count(distinct x.member_id)::int
           from move_request w, lateral (values (w.member_id), (w.with_member_id)) x(member_id)
          where w.to_room_id = r.id and w.status = 'waiting' and x.member_id is not null) as "waitingPeople",
        o.id as "occupancyId", rt.max_occupants as "maxOccupants",
        coalesce((
          select json_agg(json_build_object('id', i.id, 'moveInOn', i.move_in_on) order by i.created_at)
            from invite_code i
           where i.room_id = r.id and i.used_at is null and i.revoked_at is null and i.expires_at > ${at}::timestamptz
        ), '[]'::json) as "openCodes",
        coalesce((
          select json_agg(json_build_object('occupancyId', ro.id, 'tenancyId', ro.tenancy_id, 'startsOn', ro.starts_on, 'endsOn', ro.ends_on))
            from occupancy ro
           where ro.room_id = r.id and (ro.ends_on is null or ro.ends_on >= (${at}::timestamptz at time zone k.timezone::text)::date)
        ), '[]'::json) as "occupants"
      from move_out_notice n
      join occupancy o on o.id = n.occupancy_id
      join room r on r.id = o.room_id
      join room_type rt on rt.id = r.room_type_id
      join kos k on k.id = r.kos_id
      join member_profile p on p.member_id = n.member_id
      where n.id = ${noticeId}`);
    return rows[0];
  });
  if (!row) throw new NotFound("moveOutNotice");
  assertCan(actor, "moveOut.confirm", row.kosId);
  return row;
}

export type WaitingEntry = {
  requestId: string;
  status: (typeof moveRequestStatus.enumValues)[number];
  name: string;
  withName: string | null;
  fromRoomName: string;
  askedAt: string;
};

export type WaitingRoom = { roomId: string; roomName: string; entries: WaitingEntry[] };

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Everyone waiting for a room in one kos, grouped by room in waitlist order. */
export async function waitingIn(actor: Actor, kosId: string): Promise<{ timeZone: KosTimeZone; rooms: WaitingRoom[] }> {
  assertCan(actor, "moveRequest.decide", kosId);
  const row = await withOrg(scopeOf(actor), async (tx) => {
    const { rows } = await tx.execute<{ timeZone: KosTimeZone; rooms: WaitingRoom[] }>(sql`
      select k.timezone as "timeZone", coalesce((
        select json_agg(json_build_object('roomId', r.id, 'roomName', r.name, 'entries', (
          select json_agg(json_build_object('requestId', m.id, 'status', m.status, 'name', p.display_name,
                   'withName', wp.display_name, 'fromRoomName', fr.name, 'askedAt', m.created_at) order by m.position)
            from move_request m
            join member_profile p on p.member_id = m.member_id
            left join member_profile wp on wp.member_id = m.with_member_id
            join room fr on fr.id = m.from_room_id
           where m.to_room_id = r.id and m.status in ('waiting', 'pending')
        )))
          from room r
         where r.kos_id = k.id and exists (select 1 from move_request m where m.to_room_id = r.id and m.status in ('waiting', 'pending'))
      ), '[]'::json) as "rooms"
      from kos k where k.id = ${kosId}`);
    return rows[0];
  });
  if (!row) throw new NotFound("kos");
  return { timeZone: row.timeZone, rooms: row.rooms.sort((a, b) => byName.compare(a.roomName, b.roomName)) };
}

export type MoveTarget = {
  id: string;
  name: string;
  typeName: string;
  maxOccupants: number;
  /** Its price for new tenants, which a move pays. */
  price: Rupiah;
  /** The first day it's free, today or later. Null while it has no free date. */
  freeFrom: IsoDate | null;
};

/**
 * The rooms of a kos a tenant could be moved to from `fromRoomId`: active,
 * not marked Reserved or Under repair (as bookMove() reads it), with the first
 * day each is free. The page shows those free on the chosen date.
 */
export async function moveTargets(actor: Actor, kosId: string, fromRoomId: string, now: Date = new Date()): Promise<MoveTarget[]> {
  assertCan(actor, "stay.move", kosId);
  const at = now.toISOString();
  const rows = await withOrg(scopeOf(actor), async (tx) => {
    const today = sql`(${at}::timestamptz at time zone k.timezone::text)::date`;
    const { rows } = await tx.execute<MoveTarget>(sql`
      select r.id, r.name, t.name as "typeName", t.max_occupants as "maxOccupants", coalesce(r.rent_override, t.price)::int as "price",
        ${freeFromSql(at, today)} as "freeFrom"
      from room r
      join kos k on k.id = r.kos_id
      join room_type t on t.id = r.room_type_id
      where r.kos_id = ${kosId} and r.id <> ${fromRoomId} and r.archived_at is null
        and (r.status = 'vacant' or exists (select 1 from tenancy te where te.room_id = r.id and (te.ends_on is null or te.ends_on >= ${today})))`);
    return rows;
  });
  return rows.sort((a, b) => byName.compare(a.name, b.name));
}
