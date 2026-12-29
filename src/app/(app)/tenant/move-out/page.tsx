import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Note } from "@/components/note";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { StepNumber } from "@/components/step-mark";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatList } from "@/i18n/format";
import { daysBetween } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { tenantStay } from "@/server/tenants/stay";
import { NoticeForm } from "../_move-out/notice-form";
import { ACCOUNT_PATH } from "../_move-out/paths";
import { requireTabTenant } from "../tab-actor";

/**
 * Move out (MoveOut), from Account. It says first what the notice undoes: an
 * open request, or an approved move. While a move the owner made is booked
 * there's no form, only who to ask. The steps for the last bill and the
 * deposit come in Phase 2.
 */
export default async function MoveOutPage() {
  const actor = await requireTabTenant();
  const [t, tCommon, stay, locale] = await Promise.all([getTranslations("tenant.moveOut"), getTranslations("common.button"), tenantStay(actor), getLocale().then(parseLocale)]);
  const { move, request, room, earliestLastDay } = stay;
  if (!earliestLastDay || !room || stay.notice || (stay.endsOn && !move)) redirect(ACCOUNT_PATH);

  const owner = actor.ownerName ?? "unknown";
  const header = <ScreenHeader variant="sub" title={t("title")} backHref={ACCOUNT_PATH} backLabel={tCommon("back")} />;
  if (move?.byOwner) {
    return (
      <>
        {header}
        <Note kind="info">{t("ownerMove", { owner, room: move.toRoomName, day: formatDay(move.moveOn, locale) })}</Note>
      </>
    );
  }

  const both = (move ?? request)?.otherName;
  const name = both ? firstName(both) : "";
  const undoes = move
    ? t(both ? "cancelsMoveBoth" : "cancelsMove", { room: move.toRoomName, day: formatDay(move.moveOn, locale), name })
    : request
      ? t(both ? "withdrawsRequestBoth" : "withdrawsRequest", { room: request.toRoomName, name })
      : null;
  // Someone moving with them stays on too, once the move is cancelled.
  const mate = stay.roommates.find((r) => r.endsOn === null || (move !== null && r.name === move.otherName));
  // The owner does the checks in a kos without a caretaker.
  const checker = stay.caretakers.length > 0 ? formatList(stay.caretakers, locale, "disjunction") : owner;
  return (
    <>
      {header}
      <NoticeForm earliest={earliestLastDay} noticeDays={daysBetween(stay.today, earliestLastDay)} cancelsMove={move !== null}>
        {undoes && <Note kind="info">{undoes}</Note>}
        <Section title={t("next")}>
          <Card>
            <ListRow leading={<StepNumber n={1} label={t("step", { n: 1 })} />} title={t("confirms", { owner })} secondary={t("confirmsDetail")} />
            <ListRow leading={<StepNumber n={2} label={t("step", { n: 2 })} />} title={t("roomCheck")} secondary={t("roomCheckDetail", { name: checker })} />
          </Card>
        </Section>
        <div className="flex flex-col gap-1 px-1 text-secondary text-ink-muted">
          {mate && <p className="break-words">{t("mateStays", { name: firstName(mate.name), room: room.name })}</p>}
          <p className="break-words">{t("cancelUntil", { owner })}</p>
        </div>
      </NoticeForm>
    </>
  );
}
