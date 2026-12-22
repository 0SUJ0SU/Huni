import { addDays, type IsoDate } from "./dates";

type Status = "occupied" | "reserved" | "maintenance" | "vacant";
type Occupant = { name: string; startsOn: IsoDate; endsOn: IsoDate | null };
type Row = { status: Status; occupants: Occupant[]; availableFrom: IsoDate | null; waiting: number };

/**
 * A room row's second line on the Rooms tab (OwnerRooms):
 * - `living`: who lives there today ("Nadia and Putri"), with the last day once everyone has one ("Budi, leaving 31 Jan")
 * - `movingIn`: who moves in first and when, for a room reserved by an upcoming stay
 * - `type`: the type's name (reserved by a code or by hand, under repair)
 * - `freeNow`: "Deluxe, free now"
 */
export type RoomLine =
  | { kind: "living"; names: string[]; leavingOn: IsoDate | null }
  | { kind: "movingIn"; names: string[]; on: IsoDate }
  | { kind: "type" }
  | { kind: "freeNow" };

/** The row's value: how many are waiting for it, else the type for an occupied room, else its status. */
export type RoomValue = { kind: "waiting"; count: number } | { kind: "type" } | { kind: "status"; status: Exclude<Status, "occupied"> };

export function roomRowLines(row: Row, today: IsoDate): { line: RoomLine; value: RoomValue } {
  const value: RoomValue =
    row.waiting > 0 ? { kind: "waiting", count: row.waiting } : row.status === "occupied" ? { kind: "type" } : { kind: "status", status: row.status };

  const living = row.occupants.filter((o) => o.startsOn <= today);
  if (living.length > 0) {
    return { line: { kind: "living", names: living.map((o) => o.name), leavingOn: row.availableFrom && addDays(row.availableFrom, -1) }, value };
  }
  const upcoming = row.occupants.filter((o) => o.startsOn > today);
  if (upcoming.length > 0) {
    const on = upcoming.reduce((min, o) => (o.startsOn < min ? o.startsOn : min), upcoming[0]!.startsOn);
    return { line: { kind: "movingIn", names: upcoming.filter((o) => o.startsOn === on).map((o) => o.name), on }, value };
  }
  return { line: row.status === "vacant" ? { kind: "freeNow" } : { kind: "type" }, value };
}

/** The Rooms tab's filter: All, Vacant, Repair. */
export const ROOM_FILTERS = ["all", "vacant", "repair"] as const;
export type RoomFilter = (typeof ROOM_FILTERS)[number];

export function parseRoomFilter(value: string | undefined): RoomFilter {
  return (ROOM_FILTERS as readonly string[]).includes(value ?? "") ? (value as RoomFilter) : "all";
}

const matches = (filter: RoomFilter, status: Status) => filter === "all" || (filter === "vacant" ? status === "vacant" : status === "maintenance");

/** How many rooms each filter shows. */
export function roomFilterCounts(groups: readonly { rooms: readonly { status: Status }[] }[]): Record<RoomFilter, number> {
  const rooms = groups.flatMap((g) => g.rooms);
  return { all: rooms.length, vacant: rooms.filter((r) => matches("vacant", r.status)).length, repair: rooms.filter((r) => matches("repair", r.status)).length };
}

/** The groups with only the rooms the filter shows. Groups left empty are dropped. */
export function filterRoomGroups<G extends { rooms: readonly { status: Status }[] }>(groups: readonly G[], filter: RoomFilter): G[] {
  return groups.map((g) => ({ ...g, rooms: g.rooms.filter((r) => matches(filter, r.status)) })).filter((g) => g.rooms.length > 0);
}
