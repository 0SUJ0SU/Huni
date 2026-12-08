import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { kos, occupancy, room } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { type Actor, can } from "../permissions/can";

export type RoomStatus = (typeof room.$inferSelect)["status"];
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

/** A kos's active rooms for Rooms (owner and caretaker), read-only. Refused unless can(actor, "room.read", kosId). */
export async function roomsOf(actor: Actor, kosId: string): Promise<RoomGroup[]> {
  if (!can(actor, "room.read", kosId)) throw new Error("Not allowed to read rooms of this kos");
  const rows = await withOrg({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
    tx
      .select({ id: room.id, name: room.name, status: room.status, groupLabel: room.groupLabel })
      .from(room)
      .where(and(eq(room.kosId, kosId), isNull(room.archivedAt))),
  );
  return groupRooms(rows);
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
