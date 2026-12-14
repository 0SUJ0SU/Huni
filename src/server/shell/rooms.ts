import "server-only";
import { and, eq, gt, gte, inArray, isNull, or } from "drizzle-orm";
import { todayIn } from "@/lib/dates";
import { inviteCode, kos, occupancy, room, tenancy } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { type Actor, can } from "../permissions/can";
import { type RoomStatus, roomStatus } from "../rooms/status";

export type { RoomStatus };
export type RoomRow = { id: string; name: string; status: RoomStatus };
export type RoomGroup = { label: string | null; rooms: RoomRow[] };

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Sorts rooms into their groups (floors), groups and names in natural order ("2A" before "10A"); ungrouped rooms last. */
export function groupRooms(rows: Array<RoomRow & { groupLabel: string | null }>): RoomGroup[] {
  const groups = new Map<string | null, RoomRow[]>();
  for (const { groupLabel, ...r } of rows) {
    const label = groupLabel?.trim() || null;
    groups.set(label, [...(groups.get(label) ?? []), r]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : byName.compare(a, b)))
    .map(([label, rooms]) => ({ label, rooms: rooms.sort((x, y) => byName.compare(x.name, y.name)) }));
}

/**
 * A kos's active rooms for Rooms (owner and caretaker), read-only, with the
 * status `roomStatus()` computes from stays and open tenant codes on the kos's
 * today. Refused unless can(actor, "room.read", kosId).
 */
export async function roomsOf(actor: Actor, kosId: string, now: Date = new Date()): Promise<RoomGroup[]> {
  if (!can(actor, "room.read", kosId)) throw new Error("Not allowed to read rooms of this kos");
  const rows = await withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const [place] = await tx.select({ timezone: kos.timezone }).from(kos).where(eq(kos.id, kosId));
    if (!place) return [];
    const today = todayIn(place.timezone, now);
    const rooms = await tx
      .select({ id: room.id, name: room.name, status: room.status, groupLabel: room.groupLabel })
      .from(room)
      .where(and(eq(room.kosId, kosId), isNull(room.archivedAt)));
    const roomIds = rooms.map((r) => r.id);
    if (!roomIds.length) return [];
    const stays = await tx
      .select({ roomId: tenancy.roomId, startsOn: tenancy.startsOn, endsOn: tenancy.endsOn })
      .from(tenancy)
      .where(and(inArray(tenancy.roomId, roomIds), or(isNull(tenancy.endsOn), gte(tenancy.endsOn, today))));
    const invites = await tx
      .select({ roomId: inviteCode.roomId })
      .from(inviteCode)
      .where(
        and(
          inArray(inviteCode.roomId, roomIds),
          isNull(inviteCode.usedAt),
          isNull(inviteCode.revokedAt),
          gt(inviteCode.expiresAt, now),
        ),
      );
    const staysOf = groupBy(stays, (s) => s.roomId);
    const invitesOf = groupBy(invites, (i) => i.roomId);
    return rooms.map((r) => ({ ...r, status: roomStatus(r, staysOf.get(r.id) ?? [], invitesOf.get(r.id) ?? [], today) }));
  });
  return groupRooms(rows);
}

function groupBy<T, K>(rows: readonly T[], key: (row: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const row of rows) map.set(key(row), [...(map.get(key(row)) ?? []), row]);
  return map;
}


export type TenantRoom = { roomName: string; kosName: string; timeZone: (typeof kos.$inferSelect)["timezone"] };

/** The tenant's current room and kos, for Home's "Your room" row. Null after moving out. */
export async function tenantRoom(actor: Actor): Promise<TenantRoom | null> {
  if (actor.role !== "tenant" || !actor.tenantRoomId) return null;
  const [row] = await withOrg({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
    tx
      .select({ roomName: room.name, kosName: kos.name, timeZone: kos.timezone })
      .from(occupancy)
      .innerJoin(room, and(eq(room.id, occupancy.roomId), eq(room.orgId, occupancy.orgId)))
      .innerJoin(kos, and(eq(kos.id, room.kosId), eq(kos.orgId, room.orgId)))
      .where(and(eq(occupancy.memberId, actor.memberId), isNull(occupancy.endsOn))),
  );
  return row ?? null;
}
