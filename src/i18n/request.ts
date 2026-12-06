import { getRequestConfig } from "next-intl/server";
import { resolveLocale } from "./locale";
import { messagesFor } from "./messages";

/** next-intl without locale routing: the locale comes from the user or a cookie, never the URL. */
export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  return {
    locale,
    messages: messagesFor(locale),
    // Pages format kos dates with the kos's own zone (src/i18n/format.ts); this is only next-intl's default.
    timeZone: "Asia/Jakarta",
  };
});
