import { ClipboardCheck, Key, User } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatDayWithYear, formatTime } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import type { CheckDetail } from "@/server/checks/read";
import { CheckForm } from "./check-form";
import { CompareRow } from "./compare-row";
import { FinishedAreas } from "./finished-areas";
import { slidesOf } from "./slides";

/**
 * A check-in or check-out (CareCheckIn, CareCheckOut), being done or finished.
 * The same screen for owners and caretakers. Finished, tenants see it too.
 */
export async function CheckScreen({ check, backHref }: { check: CheckDetail; backHref: string }) {
  const [t, tArea, tCommon, locale] = await Promise.all([getTranslations("checks"), getTranslations("checkArea"), getTranslations("common.button"), getLocale().then(parseLocale)]);
  const checkIn = check.kind === "move_in";
  const dayOf = (at: string) => formatDayWithYear(todayIn(check.timeZone, new Date(at)), locale);
  const name = firstName(check.name);
  const when = () => {
    if (check.date === null) return undefined;
    const day = formatDay(check.date, locale);
    if (!checkIn) return t("lastDay", { day });
    if (check.date === check.today && !check.doneAt) return t("movingInToday");
    return check.date > check.today ? t("movingIn", { day }) : t("movedIn", { day });
  };
  const slides = slidesOf(check, {
    area: (area) => (area.custom ? area.area : tArea(area.area as "bed")),
    moveIn: check.moveIn ? t("moveInOn", { date: dayOf(check.moveIn.doneAt) }) : "",
    now: check.doneAt ? t(checkIn ? "moveInOn" : "moveOutOn", { date: dayOf(check.doneAt) }) : t("now"),
  });
  const done = check.doneAt ? new Date(check.doneAt) : null;
  return (
    <>
      <ScreenHeader variant="sub" title={t(checkIn ? "titleIn" : "titleOut", { room: check.roomName })} backHref={backHref} backLabel={tCommon("back")} />
      <Card>
        <ListRow icon={User} title={check.name} secondary={when()} />
        {done && (
          <ListRow
            icon={ClipboardCheck}
            title={t("finishedBy", { name: check.doneBy ?? "" })}
            secondary={t("finishedAt", { day: dayOf(check.doneAt!), time: formatTime(done, { locale, timeZone: check.timeZone }) })}
          />
        )}
        {!checkIn && <CompareRow slides={slides.filter((s) => s.figures[0]!.src !== null)} date={check.moveIn && dayOf(check.moveIn.doneAt)} />}
      </Card>
      {done ? (
        <>
          <Section title={t("roomCheck")}>
            <FinishedAreas areas={check.areas} before={check.moveIn?.areas ?? null} slides={slides} />
          </Section>
          <Card>
            <ListRow
              icon={Key}
              title={checkIn ? t("keysGiven") : t("keysReturned")}
              amount={!checkIn && check.keysTotal ? t("keysOf", { count: check.keysCount ?? 0, total: check.keysTotal }) : (check.keysCount ?? 0)}
            />
          </Card>
        </>
      ) : (
        <CheckForm check={check} hint={<p className="px-1 text-secondary text-ink-muted">{t(checkIn ? "hintIn" : "hintOut", { name })}</p>} />
      )}
    </>
  );
}
