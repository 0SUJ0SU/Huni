import "server-only";
import * as Sentry from "@sentry/nextjs";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { flags } from "@/lib/flags";
import { currentSession } from "@/server/auth/current-session";
import { DEFAULT_LOCALE, LOCALE_COOKIE, type Locale, parseLocale } from "./config";

/**
 * The locale for this request: `user.locale` when signed in, else the
 * NEXT_LOCALE cookie, else English. Until FEATURE_INDONESIAN is on, always
 * English, so Indonesian dates never sit next to English text.
 */
export async function resolveLocale(): Promise<Locale> {
  if (!flags.indonesian) return DEFAULT_LOCALE;
  const cookie = parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  try {
    const session = await currentSession();
    if (session) return parseLocale((session.user as { locale?: unknown }).locale);
  } catch (error) {
    unstable_rethrow(error);
    Sentry.captureException(error, { tags: { area: "i18n" } });
  }
  return cookie;
}
