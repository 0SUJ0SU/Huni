import type { LivingHere, RoomDetail } from "@/server/rooms/detail";
import type { RoomCodes } from "./code-warning";

const here = (occupants: readonly LivingHere[]) => occupants.filter((o) => o.state === "current" && o.move === null);

/** Someone living here today with no last day and no move booked can be moved, or checked out. */
export const movable = (occupants: readonly LivingHere[]) => here(occupants).filter((o) => o.endsOn === null);
export const checkOutable = movable;

/** Someone living here today with a last day, from a notice or a check-out, can have it changed. */
export const withLastDay = (occupants: readonly LivingHere[]) =>
  here(occupants).filter((o): o is LivingHere & { endsOn: NonNullable<LivingHere["endsOn"]> } => o.endsOn !== null);

/** For CodeWarning: only what it needs, so no phone or notice reaches the form. */
export const codesOf = (room: Pick<RoomDetail, "openCodes" | "occupants" | "type">): RoomCodes => ({
  openCodes: room.openCodes.map(({ id, moveInOn }) => ({ id, moveInOn })),
  maxOccupants: room.type.maxOccupants,
  occupants: room.occupants.map(({ occupancyId, tenancyId, startsOn, endsOn }) => ({ occupancyId, tenancyId, startsOn, endsOn })),
});
