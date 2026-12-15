import { addDays, type IsoDate, todayIn } from "@/lib/dates";
import { isActiveOn, isUpcoming } from "../rooms/status";

/** How long a former tenant keeps read-only access after their last stay ends (spec section 7). */
export const FORMER_TENANT_ACCESS_DAYS = 90;

export type TenantState = "upcoming" | "current" | "former";

/** One of a tenant's occupancies, with the kos timezone that dates it. */
export type TenantStay = {
  tenancyId: string;
  roomId: string;
  kosId: string;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  timezone: string;
};

export type TenantStanding = {
  state: TenantState;
  kosId: string;
  /** The current room, or the upcoming one. Null for a former tenant. */
  roomId: string | null;
  /** The stay that gave this standing: current, upcoming, or the last one that ended. */
  tenancyId: string;
  /** Former tenants only: the last day they can still sign in to this org. */
  accessUntil: IsoDate | null;
};

/**
 * Where a tenant stands, from their occupancies (spec section 7). Each stay is
 * dated in its own kos's timezone.
 *
 * - Current: a stay is active today. Wins over everything else, so a tenant
 *   with a move booked stays current in their old room until it ends.
 * - Upcoming: no current stay, one starting later (the earliest of them).
 * - Former: every stay has ended; access lasts until 90 days after the last
 *   `ends_on`, that day included.
 * - Null: no stay at all (a cancelled move-in), or a former tenant past the
 *   window. The membership has ended, like no membership.
 */
export function tenantStanding(stays: readonly TenantStay[], now: Date = new Date()): TenantStanding | null {
  const dated = stays.map((stay) => ({ stay, today: todayIn(stay.timezone, now) }));

  const current = dated.find(({ stay, today }) => isActiveOn(stay, today));
  if (current) return standing("current", current.stay, current.stay.roomId, null);

  const upcoming = dated
    .filter(({ stay, today }) => isUpcoming(stay, today))
    .sort((a, b) => a.stay.startsOn.localeCompare(b.stay.startsOn))[0];
  if (upcoming) return standing("upcoming", upcoming.stay, upcoming.stay.roomId, null);

  const last = dated
    .filter((d): d is { stay: TenantStay & { endsOn: IsoDate }; today: IsoDate } => d.stay.endsOn !== null)
    .sort((a, b) => b.stay.endsOn.localeCompare(a.stay.endsOn))[0];
  if (!last) return null;
  const accessUntil = addDays(last.stay.endsOn, FORMER_TENANT_ACCESS_DAYS);
  return last.today <= accessUntil ? standing("former", last.stay, null, accessUntil) : null;
}

function standing(state: TenantState, stay: TenantStay, roomId: string | null, accessUntil: IsoDate | null): TenantStanding {
  return { state, kosId: stay.kosId, roomId, tenancyId: stay.tenancyId, accessUntil };
}
