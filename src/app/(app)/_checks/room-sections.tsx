import { Images } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDayWithYear, type KosTimeZone } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import type { CheckDue } from "@/server/checks/due";
import { CHECK_ICON, checkDueLine } from "../caretaker/_todo/todo-list";
import { checkPath, finishedCheckPath, type RoleBase } from "./paths";

/** "Room check due" on a room's page, with the "Check in" or "Check out" button. For owners too, since a kos may have no caretaker. */
export async function RoomChecksDue({ due, base }: { due: CheckDue[]; base: Exclude<RoleBase, "/tenant"> }) {
  if (due.length === 0) return null;
  const [t, locale] = await Promise.all([getTranslations("checks.due"), getLocale().then(parseLocale)]);
  const lines = await Promise.all(due.map((c) => checkDueLine(c, locale)));
  return (
    <Section title={t("title")}>
      <Card>
        {due.map((c, i) => {
          const checkIn = c.kind === "move_in";
          return (
            <ListRow
              key={`${c.kind}-${c.occupancyId}`}
              icon={CHECK_ICON[c.kind]}
              title={t(checkIn ? "in" : "out", { name: firstName(c.name) })}
              secondary={lines[i]}
              action={
                <Button href={checkPath(base, c.occupancyId, c.kind)} variant="row" aria-label={t(checkIn ? "startInName" : "startOutName", { name: c.name })}>
                  {t(checkIn ? "startIn" : "startOut")}
                </Button>
              }
            />
          );
        })}
      </Card>
    </Section>
  );
}

/** The room's finished checks, newest first, each opening its photos. Tenants see their own stay's, so those come without names. */
export async function ConditionPhotos({
  checks,
  timeZone,
  base,
}: {
  checks: { id: string; kind: "move_in" | "move_out"; doneAt: string; name?: string }[];
  timeZone: KosTimeZone;
  base: RoleBase;
}) {
  if (checks.length === 0) return null;
  const [t, locale] = await Promise.all([getTranslations("checks.history"), getLocale().then(parseLocale)]);
  return (
    <Section title={t("title")}>
      <Card>
        {checks.map((c) => {
          const date = formatDayWithYear(todayIn(timeZone, new Date(c.doneAt)), locale);
          const line = c.name ? t(c.kind === "move_in" ? "inName" : "outName", { name: firstName(c.name), date }) : t(c.kind === "move_in" ? "in" : "out", { date });
          return <ListRow key={c.id} icon={Images} title={t("photos")} secondary={line} href={finishedCheckPath(base, c.id)} />;
        })}
      </Card>
    </Section>
  );
}
