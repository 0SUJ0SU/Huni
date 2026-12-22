import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import { kos, room } from "../db/schema/huni";
import type { ManualRoomStatus } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan, NotFound } from "../errors";
import type { Actor } from "../permissions/can";
import { availableFrom, type DateRun, isActiveOn, type RoomStatus, roomStatus } from "../rooms/status";

export type { RoomStatus };

/** Someone living in the room today or moving in later. */
export type RoomOccupant = { memberId: string; name: string; startsOn: IsoDate; endsOn: IsoDate | null };

export type RoomRow = {
  id: string;
  name: string;
  status: RoomStatus;
  typeName: string;
  /** Today's occupants first, then anyone moving in, by start. */
  occupants: RoomOccupant[];
  /** "Available from": the day after the last occupant leaves, when every one of them has a last day. */
  availableFrom: IsoDate | null;
  /** Requests waiting for this room or pending, the count on the row's value. */
  waiting: number;
};
export type RoomGroup = { label: string | null; rooms: RoomRow[] };

export type RoomsTab = {
  today: IsoDate;
  groups: RoomGroup[];
  /** Active types, for the Room types row. */
  typeNames: string[];
  /** The Tenants row: people living here today, and in how many rooms. */
  living: { people: number; rooms: number };
  /** People waiting for a room or with a request pending, each counted once. */
  waitingPeople: number;
  /** Archived rooms, so they can be opened and restored, with the kos's date each was archived on. */
  archived: ArchivedRoom[];
};

export type ArchivedRoom = { id: string; name: string; archivedOn: IsoDate };

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Sorts rooms into their groups (floors), groups and names in natural order ("2A" before "10A"). Ungrouped rooms come last. */
export function groupRooms<R extends { name: string }>(rows: Array<R & { groupLabel: string | null }>): { label: string | null; rooms: R[] }[] {
  const groups = new Map<string | null, R[]>();
  for (const { groupLabel, ...r } of rows) {
    const label = groupLabel?.trim() || null;
    groups.set(label, [...(groups.get(label) ?? []), r as unknown as R]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : byName.compare(a, b)))
    .map(([label, rooms]) => ({ label, rooms: rooms.sort((x, y) => byName.compare(x.name, y.name)) }));
}

type RawRoom = {
  id: string;
  name: string;
  groupLabel: string | null;
  status: ManualRoomStatus;
  typeName: string;
  stays: DateRun[];
  occupants: RoomOccupant[];
  openInvites: number;
  waiting: number;
  waitingMembers: string[];
};

type RawTab = { today: IsoDate; typeNames: string[]; rooms: RawRoom[]; archived: ArchivedRoom[] };

/** Turns the query's rows into the tab. Pure, so the counting rules have unit tests. */
export function shapeRoomsTab(raw: RawTab): RoomsTab {
  const { today } = raw;
  const livingNow = raw.rooms.map((r) => r.occupants.filter((o) => isActiveOn(o, today)));
  const rows = raw.rooms.map((r) => ({
    id: r.id,
    name: r.name,
    groupLabel: r.groupLabel,
    status: roomStatus(r, r.stays, Array.from({ length: r.openInvites }), today),
    typeName: r.typeName,
    occupants: [...r.occupants].sort((a, b) => a.startsOn.localeCompare(b.startsOn) || byName.compare(a.name, b.name)),
    availableFrom: availableFrom(r.occupants.filter((o) => o.endsOn === null || o.endsOn >= today)),
    waiting: r.waiting,
  }));
  return {
    today,
    groups: groupRooms(rows),
    typeNames: [...raw.typeNames].sort(byName.compare),
    living: {
      people: new Set(livingNow.flat().map((o) => o.memberId)).size,
      rooms: livingNow.filter((list) => list.length > 0).length,
    },
    waitingPeople: new Set(raw.rooms.flatMap((r) => r.waitingMembers)).size,
    archived: [...raw.archived].sort((a, b) => byName.compare(a.name, b.name)),
  };
}

/**
 * Everything the Rooms tab shows for one kos (owner and caretaker), in one
 * statement: each round trip from CI crosses the Pacific. It starts from the
 * kos, so a kos with types and no rooms still gives its type names, and works
 * out the kos's today in SQL so every filter uses the same date.
 */
export async function roomsTab(actor: Actor, kosId: string, now: Date = new Date()): Promise<RoomsTab> {
  assertCan(actor, "room.read", kosId);
  const at = now.toISOString();
  const raw = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<RawTab>(sql`
      with k as (
        select id, timezone, (${at}::timestamptz at time zone timezone::text)::date as today from kos where id = ${kosId}
      )
      select k.today::text as "today",
        coalesce((select json_agg(t.name) from room_type t where t.kos_id = k.id and t.archived_at is null), '[]'::json) as "typeNames",
        coalesce((select json_agg(json_build_object('id', r.id, 'name', r.name, 'archivedOn', (r.archived_at at time zone k.timezone::text)::date))
                    from room r where r.kos_id = k.id and r.archived_at is not null), '[]'::json) as "archived",
        coalesce((
          select json_agg(json_build_object(
            'id', r.id, 'name', r.name, 'groupLabel', r.group_label, 'status', r.status, 'typeName', rt.name,
            'stays', coalesce((
              select json_agg(json_build_object('startsOn', te.starts_on, 'endsOn', te.ends_on))
                from tenancy te where te.room_id = r.id and (te.ends_on is null or te.ends_on >= k.today)
            ), '[]'::json),
            'occupants', coalesce((
              select json_agg(json_build_object('memberId', o.member_id, 'name', p.display_name, 'startsOn', o.starts_on, 'endsOn', o.ends_on))
                from occupancy o join member_profile p on p.member_id = o.member_id
               where o.room_id = r.id and (o.ends_on is null or o.ends_on >= k.today)
            ), '[]'::json),
            'openInvites', (
              select count(*) from invite_code i
               where i.room_id = r.id and i.used_at is null and i.revoked_at is null and i.expires_at > ${at}::timestamptz
            ),
            'waiting', (select count(*) from move_request m where m.to_room_id = r.id and m.status in ('waiting', 'pending')),
            'waitingMembers', coalesce((
              select json_agg(x.id) from move_request m
               cross join lateral (values (m.member_id), (m.with_member_id)) as x(id)
               where m.to_room_id = r.id and m.status in ('waiting', 'pending') and x.id is not null
            ), '[]'::json)
          ))
            from room r join room_type rt on rt.id = r.room_type_id
           where r.kos_id = k.id and r.archived_at is null
        ), '[]'::json) as "rooms"
      from k`);
    return rows[0];
  });
  if (!raw) throw new NotFound("kos");
  return shapeRoomsTab(raw);
}

/** The Rooms tab's groups alone. */
export async function roomsOf(actor: Actor, kosId: string, now: Date = new Date()): Promise<RoomGroup[]> {
  return (await roomsTab(actor, kosId, now)).groups;
}

export type TenantRoom = { roomName: string; kosName: string; timeZone: (typeof kos.$inferSelect)["timezone"] };

/** The tenant's current or upcoming room and kos, for Home's "Your room" row. Null after moving out. */
export async function tenantRoom(actor: Actor): Promise<TenantRoom | null> {
  const roomId = actor.role === "tenant" ? actor.tenantRoomId : null;
  if (!roomId) return null;
  const [row] = await withOrg({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
    tx
      .select({ roomName: room.name, kosName: kos.name, timeZone: kos.timezone })
      .from(room)
      .innerJoin(kos, and(eq(kos.id, room.kosId), eq(kos.orgId, room.orgId)))
      .where(eq(room.id, roomId)),
  );
  return row ?? null;
}
