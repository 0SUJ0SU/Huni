import { INTL_LOCALE, type Locale } from "./config";

/**
 * Money, date and time formatters. Money is the same in both languages. Dates
 * and times take the locale and always the kos's time zone, never the server's.
 */

/** Whole rupiah. Stored as bigint in number mode, so values stay safe integers. */
export type Rupiah = number & { readonly __brand: "Rupiah" };

/** The three Indonesian time zones a kos can be in: WIB, WITA, WIT. */
export const KOS_TIME_ZONES = ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"] as const;
export type KosTimeZone = (typeof KOS_TIME_ZONES)[number];

function assertWholeRupiah(amount: number): void {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`Rupiah amounts are whole numbers, got ${amount}`);
}

/** Checks and brands a number as rupiah. Throws on fractions, NaN and unsafe integers. */
export function rupiah(amount: number): Rupiah {
  assertWholeRupiah(amount);
  return amount as Rupiah;
}

/** U+2212 MINUS SIGN, not a hyphen: it matches the digits' width and reads as a minus. */
const MINUS = "\u2212";

const groupedId = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });

/**
 * Rp1.818.000. Not Intl's currency style, which gives "IDR 1,818,000" or adds a
 * space. Below zero a minus sign (U+2212) comes first: −Rp50.000.
 */
export function formatRupiah(amount: number): string {
  assertWholeRupiah(amount);
  const sign = amount < 0 ? MINUS : "";
  return `${sign}Rp${groupedId.format(Math.abs(amount))}`;
}

const shortId = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const SHORT_UNITS = [
  { size: 1_000_000_000, unit: "M" },
  { size: 1_000_000, unit: "jt" },
  { size: 1_000, unit: "rb" },
] as const;

/**
 * Rp27,1 jt: one decimal at most, Indonesian units in both languages (rb, jt,
 * M). Only for a half-width tile where the full amount can't fit (Net profit on
 * owner Home). A value that rounds up to the next unit uses it: 999.960.000 is
 * Rp1 M, not Rp1.000 jt.
 */
export function formatRupiahShort(amount: number): string {
  assertWholeRupiah(amount);
  const sign = amount < 0 ? MINUS : "";
  const abs = Math.abs(amount);
  for (const [i, { size, unit }] of SHORT_UNITS.entries()) {
    if (abs < size) continue;
    const rounded = Math.round((abs / size) * 10) / 10;
    const larger = SHORT_UNITS[i - 1];
    if (rounded >= 1000 && larger) return `${sign}Rp${shortId.format(Math.round((abs / larger.size) * 10) / 10)} ${larger.unit}`;
    return `${sign}Rp${shortId.format(rounded)} ${unit}`;
  }
  return formatRupiah(amount);
}

type DateOptions = { locale: Locale; timeZone: KosTimeZone };

const formatters = new Map<string, Intl.DateTimeFormat>();
function dateFormat(locale: Locale, timeZone: KosTimeZone | "UTC", options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${timeZone}|${JSON.stringify(options)}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(INTL_LOCALE[locale], { ...options, timeZone });
    formatters.set(key, format);
  }
  return format;
}

/**
 * "Weekday, day month" from Intl's parts. Built by hand because ICU's en-GB
 * drops the comma ("Thu 25 Dec"), and the spec's strings have it in both
 * languages: Thu, 25 Dec and Kam, 25 Des.
 */
function weekdayDayMonth(date: Date, { locale, timeZone }: { locale: Locale; timeZone: KosTimeZone | "UTC" }, length: "short" | "long"): string {
  const parts = dateFormat(locale, timeZone, { weekday: length, day: "numeric", month: length }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")}, ${part("day")} ${part("month")}`;
}

/** Thu, 25 Dec (en) or Kam, 25 Des (id). */
export function formatShortDate(date: Date, options: DateOptions): string {
  return weekdayDayMonth(date, options, "short");
}

/**
 * A calendar day stored as `2027-01-31` (a stay's last day, a move date) as
 * Sun, 31 Jan. A day is already the kos's own, so it's read at UTC midnight
 * and never shifted.
 */
export function formatDay(day: string, locale: Locale): string {
  return weekdayDayMonth(new Date(`${day}T00:00:00Z`), { locale, timeZone: "UTC" }, "short");
}

/** A calendar day as Thursday, 22 January (en) or Kamis, 22 Januari (id), inside a sentence. */
export function formatDayLong(day: string, locale: Locale): string {
  return weekdayDayMonth(new Date(`${day}T00:00:00Z`), { locale, timeZone: "UTC" }, "long");
}

/** A calendar day as 1 Jan (en) or 1 Jan (id), where the weekday would crowd a row: "Current tenants pay it from 1 Jan". */
export function formatDayMonth(day: string, locale: Locale): string {
  return dateFormat(locale, "UTC", { day: "numeric", month: "short" }).format(new Date(`${day}T00:00:00Z`));
}

/** A calendar day as 1 January (en) or 1 Januari (id), for the Join card. */
export function formatDayLongMonth(day: string, locale: Locale): string {
  return dateFormat(locale, "UTC", { day: "numeric", month: "long" }).format(new Date(`${day}T00:00:00Z`));
}

/** A calendar day as 25 December 2026 (en) or 25 Desember 2026 (id), for the Privacy page. */
export function formatDayFull(day: string, locale: Locale): string {
  return dateFormat(locale, "UTC", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${day}T00:00:00Z`));
}

/** A calendar day as 2 Nov 2026, for things long past such as when a kos was archived. Read like formatDay(). */
export function formatDayWithYear(day: string, locale: Locale): string {
  return dateFormat(locale, "UTC", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${day}T00:00:00Z`));
}

/** Names as "Kos Melati 12 and Kos Kenanga 5", or with commas for more. "disjunction" says "or". */
export function formatList(items: readonly string[], locale: Locale, type: "conjunction" | "disjunction" = "conjunction"): string {
  return new Intl.ListFormat(INTL_LOCALE[locale], { type }).format(items);
}

/** Tuesday, 23 December (en) or Selasa, 23 Desember (id): the date above the Home greeting. */
export function formatGreetingDate(date: Date, options: DateOptions): string {
  return weekdayDayMonth(date, options, "long");
}

/** 09:00 (en) or 09.00 (id), 24-hour. */
export function formatTime(date: Date, { locale, timeZone }: DateOptions): string {
  return dateFormat(locale, timeZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

/**
 * A stored number the way people write it: `+6281234567890` → `0812 3456 7890`,
 * `+628123456789` → `0812 3456 789`. Anything outside `+62` comes back as stored.
 */
export function formatPhone(e164: string): string {
  if (!/^\+62\d+$/.test(e164)) return e164;
  const local = `0${e164.slice(3)}`;
  if (local.length <= 8) return local;
  return `${local.slice(0, 4)} ${local.slice(4, 8)} ${local.slice(8)}`;
}
