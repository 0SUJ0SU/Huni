import { DoorOpen, KeyRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import type { Locale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import type { CheckDue } from "@/server/checks/due";
import { checkPath } from "../../_checks/paths";

/** A check's icon, the same on Today, Rooms and the room page. */
export const CHECK_ICON = { move_in: KeyRound, move_out: DoorOpen } as const;

/** When a check was due: "Moving in today", or "Overdue, moved in Tue, 23 Dec". */
export async function checkDueLine(check: CheckDue, locale: Locale): Promise<string> {
  const t = await getTranslations("caretaker.checks");
  const day = formatDay(check.date, locale);
  if (check.kind === "move_in") return check.overdue ? t("movedIn", { day }) : t("movingInToday");
  return check.overdue ? t("lastDayWas", { day }) : t("lastDayToday");
}

/**
 * The caretaker's To do rows (CareTodayJoined): check-ins and check-outs due
 * today or overdue, oldest first, each opening the check. `showKos` starts each
 * line with the kos, for the Inbox, which covers all of them.
 */
export async function CareTodoList({ checks, showKos = false, locale }: { checks: CheckDue[]; showKos?: boolean; locale: Locale }) {
  const t = await getTranslations("caretaker.checks");
  const lines = await Promise.all(checks.map((c) => checkDueLine(c, locale)));
  return (
    <Card>
      {checks.map((c, i) => (
        <ListRow
          key={`${c.kind}-${c.occupancyId}`}
          icon={CHECK_ICON[c.kind]}
          title={t(c.kind === "move_in" ? "checkIn" : "checkOut", { name: firstName(c.name), room: c.roomName })}
          secondary={showKos ? t("inKos", { kos: c.kosName, line: lines[i]! }) : lines[i]}
          href={checkPath("/caretaker", c.occupancyId, c.kind)}
        />
      ))}
    </Card>
  );
}
