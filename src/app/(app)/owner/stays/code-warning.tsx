"use client";

import { useLocale, useTranslations } from "next-intl";
import { Note } from "@/components/note";
import { parseLocale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { type IsoDate, isIsoDate } from "@/lib/dates";
import { refusedCodes } from "@/lib/moves";

/** What decides whether an open invite code still fits: the room's codes, its size and everyone in it from today on. */
export type RoomCodes = {
  openCodes: { id: string; moveInOn: IsoDate }[];
  maxOccupants: number;
  occupants: { occupancyId: string; tenancyId: string; startsOn: IsoDate; endsOn: IsoDate | null }[];
};

/**
 * Before a last day is saved: the invite codes it would stop from working.
 * Saving is still allowed. `lastDay` is null when the notice is being cancelled.
 */
export function CodeWarning({ room, leaver, name, lastDay }: { room: RoomCodes; leaver: string; name: string; lastDay: string | null }) {
  const t = useTranslations("owner.codeWarning");
  const locale = parseLocale(useLocale());
  if (lastDay !== null && !isIsoDate(lastDay)) return null;
  const codes = refusedCodes(room.openCodes, room, leaver, lastDay);
  return codes.map((code) => (
    <Note key={code.id} kind="warning">
      {t("text", { name, day: formatDay(code.moveInOn, locale) })}
    </Note>
  ));
}
