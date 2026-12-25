import { type IsoDate } from "./dates";

type Stay = {
  state: "upcoming" | "current" | "former";
  today: IsoDate;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  notice: { status: string; lastDay: IsoDate } | null;
  move: unknown;
  emergency: unknown;
};

export type TenantHomeShows =
  | { kind: "beforeMoveIn" }
  | { kind: "movingOut"; lastDay: IsoDate; confirmed: boolean }
  | { kind: "living"; setUp: boolean }
  | { kind: "movedOut" };

/**
 * Which Home a tenant sees. A last day that comes from a booked move isn't
 * moving out. An owner can set a last day without a notice, and that counts as
 * confirmed. "Get set up" shows on the first day, then until there's an
 * emergency contact.
 */
export function tenantHomeShows(stay: Stay): TenantHomeShows {
  if (stay.state === "former") return { kind: "movedOut" };
  if (stay.state === "upcoming") return { kind: "beforeMoveIn" };
  if (stay.notice) return { kind: "movingOut", lastDay: stay.notice.lastDay, confirmed: stay.notice.status === "confirmed" };
  if (stay.endsOn && !stay.move) return { kind: "movingOut", lastDay: stay.endsOn, confirmed: true };
  return { kind: "living", setUp: stay.today === stay.startsOn || !stay.emergency };
}
