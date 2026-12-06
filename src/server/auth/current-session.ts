import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { auth, ensureAuthReady } from "./better-auth";

/** The signed-in session for this request, or null. Cached, so the root layout and pages share one lookup. */
export const currentSession = cache(async () => {
  await ensureAuthReady();
  return auth.api.getSession({ headers: await headers() });
});
