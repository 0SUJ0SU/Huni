"use client";

import { Wifi } from "lucide-react";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useSyncExternalStore } from "react";
import { formatTime, KOS_TIME_ZONES, type KosTimeZone } from "@/i18n/format";
import { Note } from "./note";

/**
 * When the last page finished loading while online. Module-level, so it
 * survives client navigations; set after each one that lands online.
 */
let lastLoaded: Date | null = null;

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** The phone's own time zone when it's one of Indonesia's three, else WIB (the zone used before there's a kos). */
function phoneTimeZone(): KosTimeZone {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (KOS_TIME_ZONES as readonly string[]).includes(zone) ? (zone as KosTimeZone) : "Asia/Jakarta";
}

/**
 * The offline note under a page header (StatesErrors, Offline): "You're
 * offline. Saved at 09:12", from `navigator.onLine` and the last time a page
 * loaded online, in the phone's own time zone. The status region is always there
 * (and out of the layout while online) so screen readers hear the note when
 * it appears.
 */
export function OfflineNote() {
  const t = useTranslations("common.offline");
  const locale = useLocale();
  const pathname = usePathname();
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);

  useEffect(() => {
    if (online) lastLoaded = new Date();
  }, [online, pathname]);

  const savedAt = online ? null : lastLoaded;
  return (
    <div role="status" className={online ? "sr-only" : undefined}>
      {!online && (
        <Note kind="info" icon={Wifi}>
          {savedAt
            ? t("savedAt", { time: formatTime(savedAt, { locale, timeZone: phoneTimeZone() }) })
            : t("noTime")}
        </Note>
      )}
    </div>
  );
}
