import "server-only";
import { getIP } from "@better-auth/core/utils/ip";
import { auth } from "./better-auth";

/**
 * The visitor's IP for the demo's rate limit, read the way Better Auth reads
 * it for its own limits (`x-forwarded-for`, which Vercel sets to the client's
 * address). Without one, every such request shares one bucket, so a missing
 * header can't be used to slip past the limit.
 */
export function requestIp(headers: Headers): string {
  return getIP(headers, auth.options) ?? "unknown";
}
