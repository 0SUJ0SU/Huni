import { Check, KeyRound, Users } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { requireRole } from "@/server/auth/require-role";
import { careToday } from "@/server/checks/due";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { CareNoKos } from "../../_shell/care-no-kos";
import { FALLBACK_TIME_ZONE } from "../../_shell/defaults";
import { HomeHeader } from "../../_shell/home-header";
import { KosSwitcher } from "../../_shell/kos-switcher";
import { CareTodoList } from "../_todo/todo-list";
import { CARE_ROOMS_PATH, CONTACTS_PATH } from "../paths";

/**
 * Caretaker Today (CareTodayJoined) for the kos picked in the switcher: a
 * welcome on the day they're added, the check-ins and check-outs due today or
 * overdue, then its Rooms and Tenant contacts.
 */
export default async function CaretakerToday() {
  const actor = await requireRole("caretaker");
  const [t, tEmpty, locale, choice] = await Promise.all([
    getTranslations("caretaker.today"),
    getTranslations("shell.empty.careToday"),
    getLocale().then(parseLocale),
    currentKosChoice(actor),
  ]);
  const kos = singleKos(choice);
  const header = <HomeHeader role="caretaker" timeZone={kos?.timeZone ?? FALLBACK_TIME_ZONE} below={<KosSwitcher choice={choice} />} />;
  if (!kos) {
    return (
      <>
        {header}
        <CareNoKos ownerName={actor.ownerName} />
      </>
    );
  }
  const day = await careToday(actor, kos.id);
  return (
    <>
      {header}
      {day.addedToday && (
        <Card className="flex flex-col gap-1.5 p-5">
          <p className="font-semibold text-ink">{t("joined", { kos: kos.name })}</p>
          <p className="text-secondary text-ink-muted">{actor.ownerName ? t("joinedText", { owner: actor.ownerName }) : t("joinedTextNoName")}</p>
        </Card>
      )}
      {day.todo.length > 0 ? (
        <Section title={t("todo")}>
          <CareTodoList checks={day.todo} locale={locale} />
        </Section>
      ) : (
        // The welcome already says what will show up here.
        !day.addedToday && <EmptyState icon={Check} title={tEmpty("title")} text={tEmpty("text")} />
      )}
      <Section title={kos.name}>
        <Card>
          <ListRow icon={KeyRound} title={t("rooms")} secondary={t("roomCount", { count: day.rooms })} href={CARE_ROOMS_PATH} />
          <ListRow icon={Users} title={t("contacts")} secondary={t("peopleCount", { count: day.people })} href={CONTACTS_PATH} />
        </Card>
      </Section>
    </>
  );
}
