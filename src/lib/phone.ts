/**
 * Indonesian phone numbers, stored as E.164 (`+6281234567890`). The database
 * checks for `+62` and 9 to 12 more digits.
 */

/** `+62`, then the national number without its leading 0. */
export type E164 = string & { readonly __brand: "E164" };

const E164_PATTERN = /^\+62[1-9][0-9]{8,11}$/;

export function isE164(value: unknown): value is E164 {
  return typeof value === "string" && E164_PATTERN.test(value);
}

/**
 * Accepts `08…`, `+62…` and `62…`, ignoring spaces, dashes, dots and brackets.
 * With the leading 0 that's 10 to 13 digits (0812 3456 7890), or 9 to 12 after
 * `+62`. Returns null for anything else.
 */
export function parsePhone(input: string): E164 | null {
  const compact = input.trim().replace(/[\s.\-()]/g, "");
  const national = /^\+?62(\d+)$/.exec(compact)?.[1] ?? /^0(\d+)$/.exec(compact)?.[1];
  if (national === undefined) return null;
  const e164 = `+62${national}`;
  return isE164(e164) ? e164 : null;
}
