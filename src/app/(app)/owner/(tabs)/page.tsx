import { Check } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { homeShows } from "@/lib/first-day";
import { requireRole } from "@/server/auth/require-role";
import { ALL_KOS, currentKosChoice, singleKos } from "@/server/kos/selection";
import { firstDaySteps, ownerTodo } from "@/server/todo/owner";
import { FALLBACK_TIME_ZONE } from "../../_shell/defaults";
import { FirstDayList } from "../../_shell/first-day";
import { HomeHeader } from "../../_shell/home-header";
import { KosSwitcher } from "../../_shell/kos-switcher";
import { OwnerTodoList, todoCount } from "../_todo/todo-list";
import { INVITE_CARETAKER_PATH } from "../caretakers/paths";
import { addRoomsPath, ROOMS_PATH } from "../rooms/paths";

/**
 * Owner Home: the header with the kos switcher, then the first-day list until
 * the kos in view has rooms and a tenant, then To do (`homeShows()`). An
 * empty To do says so instead of disappearing (StatesOwner).
 */
export default async function OwnerHome() {
  const actor = await requireRole("owner");
  const [choice, t, tInbox, locale] = await Promise.all([
    currentKosChoice(actor),
    getTranslations("owner.todo"),
    getTranslations("shell.inboxPage.todoEmpty"),
    getLocale().then(parseLocale),
  ]);
  const one = singleKos(choice);
  const inView = choice.selected === ALL_KOS ? choice.options : one ? [one] : [];
  const ticks = await Promise.all(inView.map((kos) => firstDaySteps(actor, kos.id)));
  const shows = homeShows(inView.map((kos, i) => ({ kos, ticks: ticks[i]! })));
  const todo = shows?.kind === "todo" ? await ownerTodo(actor, shows.kos.map((k) => k.id)) : null;

  return (
    <>
      <HomeHeader role="owner" timeZone={one?.timeZone ?? FALLBACK_TIME_ZONE} below={<KosSwitcher choice={choice} />} />
      {shows?.kind === "firstDay" && (
        <FirstDayList
          kosName={shows.kos.name}
          ticks={shows.ticks}
          links={{ rooms: addRoomsPath(shows.kos.id), tenants: ROOMS_PATH, caretaker: INVITE_CARETAKER_PATH }}
        />
      )}
      {todo && (
        <Section title={t("title")}>
          {todoCount(todo) > 0 ? (
            <OwnerTodoList todo={todo} showKos={inView.length > 1} locale={locale} />
          ) : (
            <EmptyState headingLevel={3} icon={Check} title={t("nothingTitle")} text={tInbox("owner")} />
          )}
        </Section>
      )}
    </>
  );
}
