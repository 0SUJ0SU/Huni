/**
 * Indonesian phone numbers (spec section 5, member_profile). Stored as E.164
 * (`+6281234567890`); the database checks `+62` and 9 to 12 more digits.
 */

/** E.164 for Indonesia: `+62`, then the national number without its leading 0. */
export type E164 = string & { readonly __brand: "E164" };

const E164_PATTERN = /^\+62[1-9][0-9]{8,11}$/;

export function isE164(value: unknown): value is E164 {
  return typeof value === "string" && E164_PATTERN.test(value);
}

/**
 * A typed number as E.164, or null if it isn't one. Accepts `08…`, `+62…` and
 * `62…`, with spaces, dashes, dots and brackets ignored: 10 to 13 digits
 * written with the leading 0 (0812 3456 7890), which is 9 to 12 after `+62`.
 */
export function parsePhone(input: string): E164 | null {
  const compact = input.trim().replace(/[\s.\-()]/g, "");
  const national = /^\+?62(\d+)$/.exec(compact)?.[1] ?? /^0(\d+)$/.exec(compact)?.[1];
  if (national === undefined) return null;
  const e164 = `+62${national}`;
  return isE164(e164) ? e164 : null;
}
