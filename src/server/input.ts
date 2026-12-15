import { isIsoDate, type IsoDate } from "@/lib/dates";
import { type Rupiah, rupiah } from "@/i18n/format";
import { MAX_PRICE } from "./db/schema/huni";
import { Refused } from "./errors";

/**
 * Checks a writer's input the way the database will, so a bad value is a
 * `Refused("invalid", { field })` instead of a constraint error. Server
 * actions check their forms first; this is the last word.
 */
export function invalid(field: string): Refused<"invalid"> {
  return new Refused("invalid", { field });
}

/** Trimmed text of 1 to `max` characters (counted as the database does, in code points). */
export function requiredText(value: string, max: number, field: string): string {
  const trimmed = value.trim();
  const length = [...trimmed].length;
  if (length < 1 || length > max) throw invalid(field);
  return trimmed;
}

/** Trimmed text of at most `max` characters, or null when empty. */
export function optionalText(value: string | null | undefined, max: number, field: string): string | null {
  const trimmed = (value ?? "").trim();
  if (trimmed === "") return null;
  if ([...trimmed].length > max) throw invalid(field);
  return trimmed;
}

/** A price or a room's own rent: whole rupiah above 0, at most Rp100.000.000. */
export function price(value: number, field: string): Rupiah {
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_PRICE) throw invalid(field);
  return rupiah(value);
}

export function isoDate(value: string, field: string): IsoDate {
  if (!isIsoDate(value)) throw invalid(field);
  return value;
}

/** A date the owner picks for a change that reaches current tenants: today or later in the kos. */
export function notBefore(date: IsoDate, today: IsoDate): IsoDate {
  if (date < today) throw new Refused("date-in-past", { today });
  return date;
}
