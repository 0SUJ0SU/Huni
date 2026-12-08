import { ROLE_HOME } from "./paths";

/**
 * The page a signed-out visitor asked for, kept through sign-in (spec section
 * 10, Role routing). It travels as `?next=` from a role page to sign-in, the
 * sign-in form and Google, then to `/`, which opens it only if it belongs to
 * the role the person signed in as.
 */
export const NEXT_PARAM = "next";

/** The header the proxy sets on role pages: the path and query that was asked for. */
export const REQUESTED_PATH_HEADER = "x-huni-path";

const ROLE_PATH = new RegExp(`^(${Object.values(ROLE_HOME).join("|")})(/[^?#]*)?(\\?[^#]*)?$`);

/**
 * A `next` value worth keeping: one of the role areas' own paths, nothing
 * else. Anything that could leave the site (`//host`, `/\host`, a scheme),
 * control characters and anything over 512 characters is dropped.
 */
export function cleanNextPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
  if (value.includes("//") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return null;
  return ROLE_PATH.test(value) ? value : null;
}

/**
 * `next` if the person may open it: it sits under `home`, the role home they
 * landed on. An owner who still has to set up a kos lands on "Set up your
 * kos", which no `next` matches, so setup always comes first.
 */
export function nextWithin(next: unknown, home: string): string | null {
  const clean = cleanNextPath(next);
  if (!clean || !(Object.values(ROLE_HOME) as string[]).includes(home)) return null;
  return clean === home || clean.startsWith(`${home}/`) || clean.startsWith(`${home}?`) ? clean : null;
}

/** `path` with `?next=` added when there's a clean `next` to carry. */
export function withNext(path: string, next: unknown): string {
  const clean = cleanNextPath(next);
  if (!clean) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${NEXT_PARAM}=${encodeURIComponent(clean)}`;
}
