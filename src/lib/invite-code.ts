/**
 * Invite code text (spec section 5, invite_code): three letters, a dash, six
 * characters from an alphabet without 0, 1, I, L and O (`MLT-7B4K2Q`). Pure,
 * for the Join field as it's typed and for the server.
 */

/** The six random characters come from these 31. */
export const INVITE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const INVITE_CODE_RANDOM_LENGTH = 6;
/** The stored form: the same check as the database's `invite_code_format`. */
export const INVITE_CODE_REGEX = /^[A-Z]{3}-[2-9A-HJKMNP-Z]{6}$/;

/**
 * A typed code as stored, the way `app_normalize_invite_code()` does it:
 * uppercase, spaces and dashes dropped, and the dash put back after three
 * characters when nine are left. Anything else comes back without dashes, so
 * a lookup finds nothing.
 */
export function normalizeInviteCode(typed: string): string {
  const compact = typed.replace(/[\s-]/g, "").toUpperCase();
  return compact.length === 9 ? `${compact.slice(0, 3)}-${compact.slice(3)}` : compact;
}

/**
 * The Join field's text as it's typed: uppercase, only letters and digits,
 * at most nine of them, with the dash shown once a fourth is typed
 * (`mlt7b` → `MLT-7B`).
 */
export function formatInviteCodeInput(typed: string): string {
  const compact = typed.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3 + INVITE_CODE_RANDOM_LENGTH);
  return compact.length > 3 ? `${compact.slice(0, 3)}-${compact.slice(3)}` : compact;
}

export function isInviteCode(value: string): boolean {
  return INVITE_CODE_REGEX.test(value);
}
