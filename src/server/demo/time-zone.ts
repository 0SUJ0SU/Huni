import type { KosTimeZone } from "@/i18n/format";

/**
 * The demo's kos are in WIB, so demo times on the sign-in pages ("You started
 * this demo at 13:05") use it. The server doesn't know the visitor's own zone.
 */
export const DEMO_TIME_ZONE: KosTimeZone = "Asia/Jakarta";
