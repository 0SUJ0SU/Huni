/** The first-day ticks Home reads for one kos (`firstDaySteps()`). */
export type FirstDayTicks = { rooms: boolean; tenants: boolean; caretaker: boolean };

/** A kos is set up once it has rooms and a tenant. A caretaker is optional and billing waits for Phase 2. */
export const kosReady = (ticks: FirstDayTicks): boolean => ticks.rooms && ticks.tenants;

export type HomeShows<K> = { kind: "firstDay"; kos: K; ticks: FirstDayTicks } | { kind: "todo"; kos: K[] };

/**
 * What owner Home shows for the kos in view, in switcher order: the first-day
 * list until a kos is set up, then To do. One kos shows its own list. All kos
 * shows To do for every kos once any is set up, else the first kos's list.
 */
export function homeShows<K>(shown: readonly { kos: K; ticks: FirstDayTicks }[]): HomeShows<K> | null {
  const first = shown[0];
  if (!first) return null;
  if (!shown.some((s) => kosReady(s.ticks))) return { kind: "firstDay", kos: first.kos, ticks: first.ticks };
  return { kind: "todo", kos: shown.map((s) => s.kos) };
}
