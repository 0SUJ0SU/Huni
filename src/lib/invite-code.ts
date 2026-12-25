/**
 * Invite code text, shared by the Join field and the server: three letters, a
 * dash, then six characters from an alphabet without 0, 1, I, L and O
 * (`MLT-7B4K2Q`).
 */

export const INVITE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const INVITE_CODE_RANDOM_LENGTH = 6;
/** Matches the database's `invite_code_format` check. */
export const INVITE_CODE_REGEX = /^[A-Z]{3}-[2-9A-HJKMNP-Z]{6}$/;

/**
 * Does what `app_normalize_invite_code()` does: uppercase, drop spaces and
 * dashes, and put the dash back after three characters when nine are left.
 * Anything else comes back without dashes, so a lookup finds nothing.
 */
export function normalizeInviteCode(typed: string): string {
  const compact = typed.replace(/[\s-]/g, "").toUpperCase();
  return compact.length === 9 ? `${compact.slice(0, 3)}-${compact.slice(3)}` : compact;
}

/**
 * The Join field while it's typed: uppercase letters and digits only, at most
 * nine, with the dash shown once a fourth is typed (`mlt7b` → `MLT-7B`).
 */
export function formatInviteCodeInput(typed: string): string {
  const compact = typed.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3 + INVITE_CODE_RANDOM_LENGTH);
  return compact.length > 3 ? `${compact.slice(0, 3)}-${compact.slice(3)}` : compact;
}

/** A code in what was pasted or scanned: an invite link (any host, since previews have their own) or the code itself. */
export function inviteCodeIn(text: string): string | null {
  const inLink = /\/join\/([^/?#\s]+)/i.exec(text)?.[1];
  const code = normalizeInviteCode(inLink ?? text);
  return isInviteCode(code) ? code : null;
}

export function isInviteCode(value: string): boolean {
  return INVITE_CODE_REGEX.test(value);
}
