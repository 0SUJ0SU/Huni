import "server-only";
import * as Sentry from "@sentry/nextjs";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { currentSession } from "@/server/auth/current-session";
import { parseTheme, THEME_COOKIE, type ThemePreference } from "./theme";

/**
 * The theme for this request: the user's saved choice when signed in, else the
 * cookie. If the session can't be read (database down), the cookie still gives
 * the page a theme, so error pages render in the right one.
 */
export async function resolveThemePreference(): Promise<ThemePreference> {
  const cookie = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  try {
    const session = await currentSession();
    if (session) return parseTheme((session.user as { theme?: unknown }).theme);
  } catch (error) {
    // Next.js signals (dynamic rendering, redirects) pass through untouched.
    unstable_rethrow(error);
    Sentry.captureException(error, { tags: { area: "theme" } });
  }
  return cookie;
}
