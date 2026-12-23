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
