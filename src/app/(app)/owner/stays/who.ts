import type { LivingHere } from "@/server/rooms/detail";

const here = (occupants: readonly LivingHere[]) => occupants.filter((o) => o.state === "current" && o.move === null);

/** Someone living here today with no last day and no move booked can be moved, or checked out. */
export const movable = (occupants: readonly LivingHere[]) => here(occupants).filter((o) => o.endsOn === null);
export const checkOutable = movable;

/** Someone living here today with a last day, from a notice or a check-out, can have it changed. */
export const withLastDay = (occupants: readonly LivingHere[]) =>
  here(occupants).filter((o): o is LivingHere & { endsOn: NonNullable<LivingHere["endsOn"]> } => o.endsOn !== null);
