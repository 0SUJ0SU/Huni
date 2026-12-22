/**
 * Room names for "Add rooms": one room, or a range like `3D` to `3F` or `101`
 * to `110`, at most 50 at a time. Both ends share a prefix and end in a number
 * or a single letter. Pure, so the form can preview the names as they're typed
 * and the server can check them again.
 */

export const MAX_ROOMS_PER_ADD = 50;
/** Matches the database's `room_name_length` check. */
export const ROOM_NAME_MAX_LENGTH = 20;

/**
 * Why a range was refused:
 *
 * - `empty`: no name typed.
 * - `too-long`: a name over 20 characters.
 * - `different-prefix`: the ends differ before their last part (`3D` to `4F`).
 * - `not-a-range`: the ends don't both end in a number or both in a letter (`3D` to `3`, `D` to `9`).
 * - `backwards`: the end comes before the start.
 * - `too-many`: more than 50 rooms.
 */
export const ROOM_RANGE_ERRORS = ["empty", "too-long", "different-prefix", "not-a-range", "backwards", "too-many"] as const;
export type RoomRangeError = (typeof ROOM_RANGE_ERRORS)[number];

export type RoomRange = { ok: true; names: string[] } | { ok: false; error: RoomRangeError };

type End = { prefix: string; kind: "number"; value: number; digits: string } | { prefix: string; kind: "letter"; value: number; upper: boolean };

function splitEnd(name: string): End | null {
  const digits = /^(.*?)(\d+)$/.exec(name);
  if (digits) return { prefix: digits[1]!, kind: "number", value: Number(digits[2]), digits: digits[2]! };
  const letter = /^(.*)([A-Za-z])$/.exec(name);
  if (letter) {
    const ch = letter[2]!;
    return { prefix: letter[1]!, kind: "letter", value: ch.toUpperCase().charCodeAt(0), upper: ch === ch.toUpperCase() };
  }
  return null;
}

/**
 * The names from `from` to `to`, both included, or one room when `to` is empty
 * or the same name. Names are trimmed. The prefix is compared ignoring case and
 * the names take the start's spelling. Numbers keep the start's zero padding
 * (`01` to `12` → `01`, `02`, … `12`).
 */
export function parseRoomRange(from: string, to?: string): RoomRange {
  const start = from.trim();
  const end = (to ?? "").trim();
  if (start === "") return { ok: false, error: "empty" };
  if (start.length > ROOM_NAME_MAX_LENGTH || end.length > ROOM_NAME_MAX_LENGTH) return { ok: false, error: "too-long" };
  if (end === "" || end === start) return { ok: true, names: [start] };

  const a = splitEnd(start);
  const b = splitEnd(end);
  if (!a || !b || a.kind !== b.kind) return { ok: false, error: "not-a-range" };
  if (a.prefix.toLowerCase() !== b.prefix.toLowerCase()) return { ok: false, error: "different-prefix" };
  if (b.value < a.value) return { ok: false, error: "backwards" };
  const count = b.value - a.value + 1;
  if (count > MAX_ROOMS_PER_ADD) return { ok: false, error: "too-many" };

  const names = Array.from({ length: count }, (_, i) => {
    const value = a.value + i;
    if (a.kind === "number") return `${a.prefix}${String(value).padStart(a.digits.length, "0")}`;
    const ch = String.fromCharCode(value);
    return `${a.prefix}${a.upper ? ch : ch.toLowerCase()}`;
  });
  // No name is longer than the longer end, so the length check above covers them all.
  return { ok: true, names };
}

/**
 * The names already used by an active room in the kos, in the order given.
 * Exact match, like the database's unique index on `(kos_id, name)`.
 */
export function takenRoomNames(names: readonly string[], existing: readonly string[]): string[] {
  const used = new Set(existing);
  return names.filter((n) => used.has(n));
}
