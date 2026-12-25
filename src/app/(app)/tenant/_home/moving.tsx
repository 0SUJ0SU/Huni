import { DoorOpen, ReceiptText } from "lucide-react";
import { useTranslations } from "next-intl";
import { Card } from "@/components/card";
import { Icon } from "@/components/icon";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { StepDone, StepNumber } from "@/components/step-mark";
import type { Locale } from "@/i18n/config";
import { formatDay, formatDayMonth, formatRupiah } from "@/i18n/format";
import { cx } from "@/lib/cx";
import { daysBetween, type IsoDate, todayIn } from "@/lib/dates";
import type { TenantStay } from "@/server/tenants/stay";

/** The move-in day, room, rent and check-in (HomeBeforeMoveIn). `checker` does the check-in. */
export function MovingInCard({ stay, checker, locale }: { stay: TenantStay; checker: string; locale: Locale }) {
  const t = useTranslations("tenant.home");
  return (
    <Card>
      <div className="flex flex-col gap-1 p-5">
        <h2 className="text-secondary text-ink-muted">{t("movingIn")}</h2>
        <span className="font-display text-tagline text-ink">{formatDay(stay.startsOn, locale)}</span>
        {stay.room && <span className="text-secondary break-words text-ink-muted">{t("roomIn", { room: stay.room.name, kos: stay.kosName })}</span>}
      </div>
      {/* Rows of their own, so no line comes above the first one. */}
      <div>
        {stay.rent !== null && <ListRow icon={ReceiptText} title={t("rent")} amount={formatRupiah(stay.rent)} />}
        <ListRow icon={DoorOpen} title={t("checkIn", { name: checker })} secondary={t("checkInDetail")} />
      </div>
    </Card>
  );
}

const STEPS = 2;

/**
 * The last day and the steps to it (HomeMovingOut), from the day a notice is
 * sent. Paying the last bill and the deposit join the steps in Phase 2.
 */
export function MovingOut({
  stay,
  lastDay,
  confirmed,
  owner,
  checker,
  locale,
}: {
  stay: TenantStay;
  lastDay: IsoDate;
  confirmed: boolean;
  owner: string;
  checker: string;
  locale: Locale;
}) {
  const t = useTranslations("tenant.home");
  // The bar fills as steps finish, not as they start.
  const finished = (confirmed ? 1 : 0) + (stay.checkedOut ? 1 : 0);
  const days = daysBetween(stay.today, lastDay);
  const dayOf = (moment: string) => formatDayMonth(todayIn(stay.timeZone, new Date(moment)), locale);
  const { notice, checkedOut } = stay;
  return (
    <>
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-secondary font-medium text-ink-muted">{t("lastDay")}</h2>
            <span className="font-display text-value-l text-ink">{formatDay(lastDay, locale)}</span>
            {days >= 0 && <span className="text-secondary text-ink-muted">{t("inDays", { days })}</span>}
          </div>
          <Icon icon={DoorOpen} size={28} className="flex-none text-ink-muted" />
        </div>
        <div role="img" aria-label={t("stepsDone", { done: finished, total: STEPS })} className="grid grid-cols-2 gap-1">
          {Array.from({ length: STEPS }, (_, i) => (
            <span key={i} className={cx("h-1.5 rounded-full", i < finished ? "bg-action" : "bg-surface-sunken")} />
          ))}
        </div>
      </Card>
      <Section title={t("beforeYouGo")}>
        <Card>
          {confirmed ? (
            <ListRow
              leading={<StepDone label={t("done")} />}
              title={<span className="text-ink-2">{notice ? t("noticeConfirmed") : t("lastDaySet")}</span>}
              secondary={notice?.confirmedAt ? t("confirmedBy", { owner, date: dayOf(notice.confirmedAt) }) : t("setBy", { owner })}
            />
          ) : (
            <ListRow
              leading={<StepNumber n={1} label={t("step", { n: 1 })} />}
              title={t("noticeWaiting", { owner })}
              secondary={notice ? t("noticeSent", { date: dayOf(notice.sentAt) }) : undefined}
            />
          )}
          <ListRow
            leading={checkedOut ? <StepDone label={t("done")} /> : <StepNumber n={2} label={t("step", { n: 2 })} />}
            title={checkedOut ? <span className="text-ink-2">{t("roomCheck")}</span> : t("roomCheck")}
            secondary={t("roomCheckWith", { name: checker })}
            value={formatDay(lastDay, locale)}
          />
        </Card>
      </Section>
    </>
  );
}
