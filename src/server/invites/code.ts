import { INVITE_CODE_ALPHABET, INVITE_CODE_RANDOM_LENGTH } from "@/lib/invite-code";

/** Words that name the kind of place, not the place: skipped for the prefix. */
const GENERIC_WORDS = new Set(["KOS", "KOST"]);
const VOWELS = new Set(["A", "E", "I", "O", "U"]);

/**
 * The code's three letters, from the kos name (spec section 5): the first
 * letter of the name, then the consonants after it, topped up with its other
 * letters if there aren't enough (`Kos Melati 12` → `MLT`, `Anggrek` → `ANG`,
 * `Kos Ayu` → `AYU`). "Kos" and "Kost" are skipped, accents are dropped, and
 * a name with fewer than three letters gives `KOS`. Only to tell codes apart;
 * the six random characters carry the security.
 */
export function invitePrefix(kosName: string): string {
  const words = kosName
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter((w) => w !== "" && !GENERIC_WORDS.has(w));
  const letters = words.join("");
  if (letters.length < 3) return "KOS";
  const [first, ...rest] = letters;
  const consonants = rest.filter((c) => !VOWELS.has(c));
  const others = rest.filter((c) => VOWELS.has(c));
  return [first, ...consonants, ...others].slice(0, 3).join("");
}

/**
 * Six characters from the code alphabet, uniformly: random bytes at or above
 * the largest multiple of 31 are thrown away rather than folded in.
 */
export function randomCodePart(randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const size = INVITE_CODE_ALPHABET.length;
  const limit = 256 - (256 % size);
  let out = "";
  while (out.length < INVITE_CODE_RANDOM_LENGTH) {
    for (const byte of randomBytes(INVITE_CODE_RANDOM_LENGTH * 2)) {
      if (byte >= limit) continue;
      out += INVITE_CODE_ALPHABET[byte % size];
      if (out.length === INVITE_CODE_RANDOM_LENGTH) break;
    }
  }
  return out;
}

/** A new code for a kos: `MLT-7B4K2Q`. The writer retries on the rare unique clash. */
export function generateInviteCode(kosName: string, randomBytes?: (n: number) => Uint8Array): string {
  return `${invitePrefix(kosName)}-${randomCodePart(randomBytes)}`;
}
