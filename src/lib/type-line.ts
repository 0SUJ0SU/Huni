import type { IsoDate } from "./dates";

type Room = { name: string; yours: boolean; availability: { kind: "free" } | { kind: "from"; date: IsoDate } | { kind: "status" } };

export type TypeLine =
  | { kind: "yours"; room: string }
  | { kind: "free"; rooms: string[] }
  | { kind: "from"; room: string; date: IsoDate }
  | { kind: "none" };

/**
 * What a room type's row says in the Kos tab: your room when it's there, then
 * the rooms free now, then the first to come free.
 */
export function typeLine(rooms: readonly Room[]): TypeLine {
  const yours = rooms.find((r) => r.yours);
  if (yours) return { kind: "yours", room: yours.name };
  const free = rooms.filter((r) => r.availability.kind === "free");
  if (free.length > 0) return { kind: "free", rooms: free.map((r) => r.name) };
  let next: { room: string; date: IsoDate } | null = null;
  for (const { name, availability } of rooms) {
    if (availability.kind === "from" && (next === null || availability.date < next.date)) next = { room: name, date: availability.date };
  }
  return next ? { kind: "from", ...next } : { kind: "none" };
}
