import "server-only";
import { sql } from "drizzle-orm";
import { type IsoDate, todayIn } from "@/lib/dates";
import type { KosTimeZone } from "@/i18n/format";
import { type TenantState, tenantStanding } from "../auth/standing";
import type { moveRequestStatus } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan, NotAllowed, NotFound } from "../errors";
import { type Actor, can } from "../permissions/can";
import type { BookedMove, OpenNotice } from "../rooms/detail";

/** One of a tenant's occupancies, with the people sharing it while it ran. */
type RawStay = {
  occupancyId: string;
  tenancyId: string;
  roomId: string;
  roomName: string;
  kosId: string;
  kosName: string;
  timezone: KosTimeZone;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  /** Others in the same stay whose dates overlap this occupancy. */
  mates: { memberId: string; name: string }[];
};

type RawTenant = { memberId: string; name: string; stays: RawStay[] };

export type TenantRow = {
  memberId: string;
  name: string;
  state: TenantState;
  occupancyId: string;
  roomId: string;
  roomName: string;
  /** Someone sharing the room in this stay. */
  sharedWith: string | null;
  startsOn: IsoDate;
  /** A last day, once one is set. For former tenants, the day they moved out. */
  endsOn: IsoDate | null;
};

export type TenantSegments = Record<TenantState, TenantRow[]>;

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** The occupancy behind a tenant's standing: the latest one in the stay `tenantStanding()` picked. */
function standingOf(tenant: RawTenant, now: Date): { state: TenantState; stay: RawStay } | null {
  const standing = tenantStanding(
    tenant.stays.map((s) => ({ tenancyId: s.tenancyId, roomId: s.roomId, kosId: s.kosId, startsOn: s.startsOn, endsOn: s.endsOn, timezone: s.timezone })),
    now,
  );
  if (!standing) return null;
  const stay = tenant.stays
    .filter((s) => s.tenancyId === standing.tenancyId)
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0]!;
  return { state: standing.state, stay };
}

function rowOf(tenant: RawTenant, state: TenantState, stay: RawStay): TenantRow {
  return {
    memberId: tenant.memberId,
    name: tenant.name,
    state,
    occupancyId: stay.occupancyId,
    roomId: stay.roomId,
    roomName: stay.roomName,
    sharedWith: stay.mates[0]?.name ?? null,
    startsOn: stay.startsOn,
    endsOn: stay.endsOn,
  };
}

/**
 * Sorts tenants of one kos into Current, Moving in and Moved out. A tenant
 * counts where their standing is: someone who left this kos and lives in
 * another of the owner's shows there, not here. Former tenants past the 90
 * days are gone. Pure, for the unit tests.
 */
export function segmentTenants(tenants: readonly RawTenant[], kosId: string, now: Date): TenantSegments {
  const segments: TenantSegments = { current: [], upcoming: [], former: [] };
  for (const tenant of tenants) {
    const found = standingOf(tenant, now);
    if (!found || found.stay.kosId !== kosId) continue;
    segments[found.state].push(rowOf(tenant, found.state, found.stay));
  }
  const byRoom = (a: TenantRow, b: TenantRow) => byName.compare(a.roomName, b.roomName) || byName.compare(a.name, b.name);
  segments.current.sort(byRoom);
  segments.upcoming.sort((a, b) => a.startsOn.localeCompare(b.startsOn) || byRoom(a, b));
  segments.former.sort((a, b) => (b.endsOn ?? "").localeCompare(a.endsOn ?? "") || byName.compare(a.name, b.name));
  return segments;
}

/** Every stay of each member matching `who`, across the org, so standing is worked out as `lookupMember()` does. */
const staysOf = (who: ReturnType<typeof sql>) => sql`
  select o.member_id as "memberId", p.display_name as "name",
    json_agg(json_build_object(
      'occupancyId', o.id, 'tenancyId', o.tenancy_id, 'roomId', o.room_id, 'roomName', r.name,
      'kosId', r.kos_id, 'kosName', k.name, 'timezone', k.timezone, 'startsOn', o.starts_on, 'endsOn', o.ends_on,
      'mates', coalesce((
        select json_agg(json_build_object('memberId', m.member_id, 'name', mp.display_name) order by m.starts_on)
          from occupancy m join member_profile mp on mp.member_id = m.member_id
         where m.tenancy_id = o.tenancy_id and m.member_id <> o.member_id
           and daterange(m.starts_on, m.ends_on, '[]') && daterange(o.starts_on, o.ends_on, '[]')
      ), '[]'::json)
    )) as "stays"
    from occupancy o
    join room r on r.id = o.room_id
    join kos k on k.id = r.kos_id
    join member_profile p on p.member_id = o.member_id
   where ${who}
   group by o.member_id, p.display_name`;

/** The Tenants page for one kos: Current, Moving in and Moved out (within the 90 days). Owners and caretakers. */
export async function tenantsOf(actor: Actor, kosId: string, now: Date = new Date()): Promise<TenantSegments> {
  assertCan(actor, "occupant.read", kosId);
  const tenants = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<RawTenant>(
      staysOf(sql`o.member_id in (select o2.member_id from occupancy o2 join room r2 on r2.id = o2.room_id where r2.kos_id = ${kosId})`),
    );
    return rows;
  });
  return segmentTenants(tenants, kosId, now);
}

export type OpenMoveRequest = {
  id: string;
  status: (typeof moveRequestStatus.enumValues)[number];
  toRoomId: string;
  toRoomName: string;
};

export type TenantDetail = TenantRow & {
  kosId: string;
  kosName: string;
  timeZone: KosTimeZone;
  phone: string | null;
  /** Owners only. Null when there's none, or for caretakers. */
  emergency: { name: string | null; relation: string | null; phone: string | null } | null;
  notice: OpenNotice | null;
  move: BookedMove | null;
  request: OpenMoveRequest | null;
};

type RawDetail = RawTenant & {
  phone: string | null;
  emergencyName: string | null;
  emergencyRelation: string | null;
  emergencyPhone: string | null;
  notices: (OpenNotice & { occupancyId: string })[];
  moves: (BookedMove & { fromRoomId: string })[];
  requests: OpenMoveRequest[];
};

function bookedFrom(moves: RawDetail["moves"], roomId: string, today: IsoDate): BookedMove | null {
  const m = moves.find((x) => x.fromRoomId === roomId && x.moveOn > today);
  return m ? { requestId: m.requestId, toRoomId: m.toRoomId, toRoomName: m.toRoomName, moveOn: m.moveOn } : null;
}

/**
 * Tenant detail: phone, emergency contact (owners only), the room they live
 * in, will live in or last lived in, and what's open about their stay.
 * NotFound for anyone who isn't a tenant with access left.
 */
export async function tenantDetail(actor: Actor, memberId: string, now: Date = new Date()): Promise<TenantDetail> {
  if (actor.role === "tenant") throw new NotAllowed("occupant.read");
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<RawDetail>(sql`
      with s as (${staysOf(sql`o.member_id = ${memberId}`)})
      select s.*, p.phone, p.emergency_name as "emergencyName", p.emergency_relation as "emergencyRelation",
        p.emergency_phone as "emergencyPhone",
        coalesce((
          select json_agg(json_build_object('id', n.id, 'occupancyId', n.occupancy_id, 'status', n.status, 'lastDay', n.last_day,
                   'reason', n.reason, 'sentAt', n.created_at, 'confirmedAt', n.confirmed_at))
            from move_out_notice n where n.member_id = s."memberId" and n.status in ('sent', 'confirmed')
        ), '[]'::json) as "notices",
        coalesce((
          select json_agg(json_build_object('requestId', m.id, 'fromRoomId', m.from_room_id, 'toRoomId', m.to_room_id,
                   'toRoomName', tr.name, 'moveOn', m.move_on))
            from move_request m join room tr on tr.id = m.to_room_id
           where m.status = 'approved' and s."memberId" in (m.member_id, m.with_member_id)
        ), '[]'::json) as "moves",
        coalesce((
          select json_agg(json_build_object('id', m.id, 'status', m.status, 'toRoomId', m.to_room_id, 'toRoomName', tr.name))
            from move_request m join room tr on tr.id = m.to_room_id
           where m.status in ('waiting', 'pending') and m.member_id = s."memberId"
        ), '[]'::json) as "requests"
      from s join member_profile p on p.member_id = s."memberId"`);
    return rows[0];
  });
  if (!raw) throw new NotFound("tenant");
  const found = standingOf(raw, now);
  if (!found) throw new NotFound("tenant");
  const { state, stay } = found;
  assertCan(actor, "occupant.read", stay.kosId, { roomId: stay.roomId });
  const today = todayIn(stay.timezone, now);
  const notice = raw.notices.find((n) => n.occupancyId === stay.occupancyId);
  const hasEmergency = raw.emergencyName || raw.emergencyPhone;
  return {
    ...rowOf(raw, state, stay),
    kosId: stay.kosId,
    kosName: stay.kosName,
    timeZone: stay.timezone,
    phone: raw.phone,
    emergency:
      hasEmergency && can(actor, "occupant.readEmergency", stay.kosId, { memberId })
        ? { name: raw.emergencyName, relation: raw.emergencyRelation, phone: raw.emergencyPhone }
        : null,
    notice: state !== "former" && notice ? { id: notice.id, status: notice.status, lastDay: notice.lastDay, reason: notice.reason, sentAt: notice.sentAt, confirmedAt: notice.confirmedAt } : null,
    move: bookedFrom(raw.moves, stay.roomId, today),
    request: state === "current" ? (raw.requests[0] ?? null) : null,
  };
}
