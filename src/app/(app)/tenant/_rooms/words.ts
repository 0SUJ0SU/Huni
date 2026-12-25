import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import type { FacilityKey } from "@/lib/facilities";
import type { Availability } from "@/server/rooms/browse";

type About = { sizeLabel: string | null; facilities: FacilityKey[]; customFacilities: string[] };

/** The words the Kos tab, a room type and a room share. */
export async function roomWords(locale: Locale) {
  const [t, tStatus, tFacility] = await Promise.all([getTranslations("tenant.rooms"), getTranslations("shell.rooms.status"), getTranslations("facility")]);
  const facilities = (type: About) => [...type.facilities.map((key) => tFacility(key)), ...type.customFacilities].join(", ");
  return {
    t,
    facilities,
    /** "3 × 4 m, AC, Desk", or nothing when the owner left both out. */
    about: (type: About) => [type.sizeLabel, facilities(type)].filter(Boolean).join(", ") || undefined,
    availability: (a: Availability) =>
      a.kind === "free" ? t("freeNow") : a.kind === "from" ? t("freeFrom", { day: formatDay(a.date, locale) }) : a.status === "occupied" ? t("noDate") : tStatus(a.status),
  };
}
