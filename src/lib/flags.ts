/**
 * Feature flags, read from the environment on the server. "1" turns a flag on.
 * Anything else, or unset, leaves it off.
 *
 * - FEATURE_INDONESIAN: the language row in Account and Indonesian as a locale
 *   (Phase 6). Off, everyone gets English.
 * - FEATURE_JOIN: "I have a code from my kos" on No kos yet, and "Join with
 *   a code" in Account.
 */
export const flags = {
  get indonesian(): boolean {
    return process.env.FEATURE_INDONESIAN === "1";
  },
  get join(): boolean {
    return process.env.FEATURE_JOIN === "1";
  },
};
