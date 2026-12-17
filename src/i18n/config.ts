/** Locales Huni has messages for. `en` is complete, and `id` falls back to `en` key by key. */
export const LOCALES = ["en", "id"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

/** The signed-out locale cookie (next-intl's name for it). */
export const LOCALE_COOKIE = "NEXT_LOCALE";

/** Unknown or missing values are English. */
export function parseLocale(value: unknown): Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value) ? (value as Locale) : DEFAULT_LOCALE;
}

/** The Intl locale behind each Huni locale: en-GB gives day-month order and 24-hour time. */
export const INTL_LOCALE: Record<Locale, string> = { en: "en-GB", id: "id-ID" };
