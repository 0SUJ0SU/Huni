import { randomInt } from "node:crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/**
 * A new row id in the same format Better Auth uses (32 characters, a-z A-Z 0-9),
 * so Huni's `org_id` and `member_id` columns match the Better Auth ids they point at.
 */
export function newId(size = 32): string {
  let id = "";
  for (let i = 0; i < size; i++) id += ALPHABET[randomInt(ALPHABET.length)];
  return id;
}
