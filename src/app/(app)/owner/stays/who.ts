import type { LivingHere } from "@/server/rooms/detail";

/** Someone living here today with no last day and no move booked can be moved. */
export const movable = (occupants: readonly LivingHere[]) => occupants.filter((o) => o.state === "current" && o.endsOn === null && o.move === null);

/** Someone living here today with no move booked can be checked out, with a last day already or not. */
export const checkOutable = (occupants: readonly LivingHere[]) => occupants.filter((o) => o.state === "current" && o.move === null);
