import type { KosTimeZone } from "@/i18n/format";

/**
 * The demo's kos are in WIB (spec section 11), so demo times on the sign-in
 * pages ("You started this demo at 13:05") use it; the visitor's own zone
 * isn't known to the server.
 */
export const DEMO_TIME_ZONE: KosTimeZone = "Asia/Jakarta";
