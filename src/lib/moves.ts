import { addDays, type IsoDate, maxDate } from "./dates";

/**
 * The day a room frees if an occupant leaves after `lastDay`: the day after
 * the stay's last occupant goes, as settleStay() ends it. Null while anyone
 * else in the stay has no last day.
 */
export function freedOn(lastDay: IsoDate, mates: readonly { endsOn: IsoDate | null }[]): IsoDate | null {
  if (mates.some((m) => m.endsOn === null)) return null;
  return addDays(mates.reduce((latest, m) => maxDate(latest, m.endsOn!), lastDay), 1);
}

/** The rooms a move of `movers` people can go to on `moveOn`: free by then and big enough. */
export function roomsFreeOn<T extends { freeFrom: IsoDate | null; maxOccupants: number }>(rooms: readonly T[], moveOn: IsoDate, movers: number): T[] {
  return rooms.filter((r) => r.freeFrom !== null && r.freeFrom <= moveOn && r.maxOccupants >= movers);
}

type Occupant = { occupancyId: string; tenancyId: string; startsOn: IsoDate; endsOn: IsoDate | null };

/**
 * The open codes that wouldn't work if `leaver` stayed until `lastDay` (null
 * for no last day): on their move-in date the leaver is still there and the
 * stay they'd join is full. Follows redeemInvite()'s rule, one code after the
 * other, so of two codes for one space only the second is refused.
 */
export function refusedCodes<C extends { moveInOn: IsoDate }>(
  codes: readonly C[],
  room: { occupants: readonly Occupant[]; maxOccupants: number },
  leaver: string,
  lastDay: IsoDate | null,
): C[] {
  const reaches = (o: { endsOn: IsoDate | null }, day: IsoDate) => o.endsOn === null || o.endsOn >= day;
  const occupants = room.occupants.map((o) => (o.occupancyId === leaver ? { ...o, endsOn: lastDay } : o));
  const joined = new Map<string, number>();
  const refused: C[] = [];
  for (const code of [...codes].sort((a, b) => a.moveInOn.localeCompare(b.moveInOn))) {
    const there = occupants.filter((o) => reaches(o, code.moveInOn)).sort((a, b) => a.startsOn.localeCompare(b.startsOn));
    const stay = there[0]?.tenancyId;
    if (!stay) continue;
    const living = there.filter((o) => o.tenancyId === stay);
    const taken = living.length + (joined.get(stay) ?? 0);
    if (taken < room.maxOccupants) joined.set(stay, (joined.get(stay) ?? 0) + 1);
    else if (living.some((o) => o.occupancyId === leaver)) refused.push(code);
  }
  return refused;
}
