import "server-only";
import { sql } from "drizzle-orm";
import type { KosTimeZone, Rupiah } from "@/i18n/format";
import { addDays, type IsoDate, maxDate } from "@/lib/dates";
import type { TenantState } from "../auth/standing";
import { withOrg } from "../db/with-org";
import { assertCan, NotAllowed, NotFound } from "../errors";
import { type Actor, can } from "../permissions/can";
import type { BookedMove, OpenNotice } from "../rooms/detail";
import { type RentRow, rentOn } from "../rooms/price";

export type EmergencyContact = { name: string | null; relation: string | null; phone: string | null };

/** Someone sharing the room, living there now or moving in. */
export type Roommate = { memberId: string; name: string; startsOn: IsoDate; endsOn: IsoDate | null };

/** `byOwner` is a move the owner made, which a notice can't undo. `otherName` is who moves with them. */
export type TenantMove = BookedMove & { byOwner: boolean; otherName: string | null };

/** A tenant's own stay: what Home, Account and Move out are drawn from. */
export type TenantStay = {
  state: TenantState;
  kosId: string;
  kosName: string;
  timeZone: KosTimeZone;
  today: IsoDate;
  startsOn: IsoDate;
  /** Set by a confirmed notice, a check-out or a booked move (then `move` is set too). */
  endsOn: IsoDate | null;
  /** The last day a former tenant can open Huni here. */
  accessUntil: IsoDate | null;
  /** The room they live in or will move into. Null after moving out, like everything about it below. */
  room: { id: string; name: string } | null;
  /** The stay's rent today, or on its first day before that. */
  rent: Rupiah | null;
  roommates: Roommate[];
  /** Who does the room check. */
  caretakers: string[];
  notice: OpenNotice | null;
  move: TenantMove | null;
  /** A move request the owner hasn't decided, theirs or their roommate's for both. */
  request: { toRoomName: string; otherName: string | null } | null;
  /** The room check on the last day is finished. */
  checkedOut: boolean;
  /** The first last day a notice sent today could have. Current tenants only. */
  earliestLastDay: IsoDate | null;
  phone: string | null;
  emergency: EmergencyContact | null;
};

type Raw = {
  kosName: string;
  timeZone: KosTimeZone;
  today: IsoDate;
  noticePeriodDays: number;
  roomId: string;
  roomName: string;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  phone: string | null;
  emergency: EmergencyContact;
  rents: RentRow[];
  roommates: Roommate[];
  caretakers: string[];
  notice: OpenNotice | null;
  move: TenantMove | null;
  request: TenantStay["request"];
  checkedOut: boolean;
};

/**
 * The signed-in tenant's stay, the one behind their standing, in one
 * statement. A former tenant gets the kos's name, their own dates and their
 * own profile, and nothing about the room.
 */
export async function tenantStay(actor: Actor, now: Date = new Date()): Promise<TenantStay> {
  const { tenantKosId: kosId, tenancyId, tenantState: state } = actor;
  if (actor.role !== "tenant" || !kosId || !tenancyId || !state) throw new NotAllowed("kos.read");
  assertCan(actor, "kos.read", kosId);
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<Raw>(sql`
      with o as (
        select o.*, r.name as room_name, k.id as kos_id, k.name as kos_name, k.timezone, k.notice_period_days,
               (${now.toISOString()}::timestamptz at time zone k.timezone::text)::date as today
          from occupancy o join room r on r.id = o.room_id join kos k on k.id = r.kos_id
         where o.tenancy_id = ${tenancyId} and o.member_id = ${actor.memberId}
         order by o.starts_on desc limit 1
      )
      select o.kos_name as "kosName", o.timezone as "timeZone", o.today::text as "today", o.notice_period_days as "noticePeriodDays",
        o.room_id as "roomId", o.room_name as "roomName", o.starts_on::text as "startsOn", o.ends_on::text as "endsOn", p.phone,
        json_build_object('name', p.emergency_name, 'relation', p.emergency_relation, 'phone', p.emergency_phone) as "emergency",
        coalesce((
          select json_agg(json_build_object('fromDate', tr.from_date, 'amount', tr.amount)) from tenancy_rent tr where tr.tenancy_id = o.tenancy_id
        ), '[]'::json) as "rents",
        coalesce((
          select json_agg(json_build_object('memberId', m.member_id, 'name', mp.display_name, 'startsOn', m.starts_on, 'endsOn', m.ends_on) order by m.starts_on)
            from occupancy m join member_profile mp on mp.member_id = m.member_id
           where m.tenancy_id = o.tenancy_id and m.member_id <> o.member_id and (m.ends_on is null or m.ends_on >= o.today)
        ), '[]'::json) as "roommates",
        coalesce((
          select json_agg(cp.display_name order by a.created_at, cp.display_name)
            from caretaker_assignment a join member_profile cp on cp.member_id = a.member_id where a.kos_id = o.kos_id
        ), '[]'::json) as "caretakers",
        (
          select json_build_object('id', n.id, 'status', n.status, 'lastDay', n.last_day, 'reason', n.reason,
                   'sentAt', n.created_at, 'confirmedAt', n.confirmed_at)
            from move_out_notice n where n.occupancy_id = o.id and n.status in ('sent', 'confirmed')
        ) as "notice",
        (
          select json_build_object('requestId', mr.id, 'toRoomId', mr.to_room_id, 'toRoomName', tr.name, 'moveOn', mr.move_on,
                   'byOwner', mr.by_owner, 'otherName', op.display_name)
            from move_request mr join room tr on tr.id = mr.to_room_id
            left join member_profile op on op.member_id = case when mr.member_id = o.member_id then mr.with_member_id else mr.member_id end
           where mr.status = 'approved' and mr.move_on > o.today and mr.from_room_id = o.room_id
             and o.member_id in (mr.member_id, mr.with_member_id)
           limit 1
        ) as "move",
        (
          select json_build_object('toRoomName', tr.name, 'otherName', op.display_name)
            from move_request mr join room tr on tr.id = mr.to_room_id
            left join member_profile op on op.member_id = case when mr.member_id = o.member_id then mr.with_member_id else mr.member_id end
           where mr.status in ('waiting', 'pending') and o.member_id in (mr.member_id, mr.with_member_id)
           limit 1
        ) as "request",
        exists (
          select 1 from condition_check c where c.occupancy_id = o.id and c.kind = 'move_out' and c.done_at is not null
        ) as "checkedOut"
      from o join member_profile p on p.member_id = o.member_id`);
    return rows[0];
  });
  if (!raw) throw new NotFound("occupancy");
  return shapeTenantStay(raw, actor);
}

/** Leaves out what the tenant's state doesn't let them see. Pure, for the unit tests. */
export function shapeTenantStay(raw: Raw, actor: Actor): TenantStay {
  const kosId = actor.tenantKosId!;
  const { today, startsOn } = raw;
  const { name, relation, phone } = raw.emergency;
  const base = {
    state: actor.tenantState!,
    kosId,
    kosName: raw.kosName,
    timeZone: raw.timeZone,
    today,
    startsOn,
    endsOn: raw.endsOn,
    accessUntil: actor.accessUntil,
    phone: raw.phone,
    emergency: name || phone ? { name, relation, phone } : null,
  };
  if (!can(actor, "room.read", kosId, { roomId: raw.roomId })) {
    return { ...base, room: null, rent: null, roommates: [], caretakers: [], notice: null, move: null, request: null, checkedOut: false, earliestLastDay: null };
  }
  return {
    ...base,
    room: { id: raw.roomId, name: raw.roomName },
    rent: rentOn(raw.rents, maxDate(today, startsOn)),
    roommates: raw.roommates,
    caretakers: raw.caretakers,
    notice: raw.notice,
    move: raw.move,
    request: raw.request,
    checkedOut: raw.checkedOut,
    earliestLastDay: can(actor, "moveOut.create", kosId) ? addDays(today, raw.noticePeriodDays) : null,
  };
}
