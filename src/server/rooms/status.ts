import { addDays, type IsoDate } from "@/lib/dates";
import type { ManualRoomStatus } from "../db/schema/huni";

/** The status people see. `maintenance` reads "Under repair". */
export type RoomStatus = "occupied" | "reserved" | "maintenance" | "vacant";

/** A stay (tenancy) or an occupant (occupancy): both are a run of dates. */
export type DateRun = { startsOn: IsoDate; endsOn: IsoDate | null };

/** Active on `day`: started on or before it and not ended before it. */
export function isActiveOn(run: DateRun, day: IsoDate): boolean {
  return run.startsOn <= day && (run.endsOn === null || run.endsOn >= day);
}

/** Starts after `day`. */
export function isUpcoming(run: DateRun, day: IsoDate): boolean {
  return run.startsOn > day;
}

/**
 * The status a room shows, first match wins:
 *
 * 1. Occupied: a stay is active today.
 * 2. Reserved: an upcoming stay, an open tenant invite, or the owner set `reserved`.
 * 3. Under repair: the owner set `maintenance`.
 * 4. Vacant.
 *
 * Only the number of open tenant codes matters. `today` is the kos's local date.
 */
export function roomStatus(
  room: { status: ManualRoomStatus },
  stays: readonly DateRun[],
  openInvites: readonly unknown[],
  today: IsoDate,
): RoomStatus {
  if (stays.some((s) => isActiveOn(s, today))) return "occupied";
  if (stays.some((s) => isUpcoming(s, today)) || openInvites.length > 0 || room.status === "reserved") return "reserved";
  if (room.status === "maintenance") return "maintenance";
  return "vacant";
}

/**
 * "Available from": the day after the last occupant's last day, when every
 * occupant has one. Null while anyone stays on with no end, and for an empty
 * list. Pass the occupants who haven't left yet.
 */
export function availableFrom(occupants: readonly DateRun[]): IsoDate | null {
  if (occupants.length === 0 || occupants.some((o) => o.endsOn === null)) return null;
  const last = occupants.reduce((max, o) => (o.endsOn! > max ? o.endsOn! : max), occupants[0]!.endsOn!);
  return addDays(last, 1);
}
