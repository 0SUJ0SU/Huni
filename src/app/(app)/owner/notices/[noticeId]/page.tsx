import { CalendarClock, CircleCheck, Clock, Info } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { Initial } from "@/components/initial";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { parseLocale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type NoticeDetail, noticeDetail } from "@/server/stays/read";
import { roomPath } from "../../rooms/paths";
import { CancelNotice, ConfirmNotice } from "../../stays/notice-forms";

/**
 * Move-out notice (OwnerMoveOutNotice): who, which room, the reason and when
 * it was sent. A sent notice gets its last day to confirm, or another date. A
 * confirmed one before its last day can have the date changed, or be
 * cancelled. Otherwise it says what became of it.
 */
export default async function NoticePage({ params }: { params: Promise<{ noticeId: string }> }) {
  const actor = await requireRole("owner");
  const { noticeId } = await params;
  let notice: NoticeDetail;
  try {
    notice = await noticeDetail(actor, noticeId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const [t, tReason, tCommon, locale] = await Promise.all([
    getTranslations("owner.notices"),
    getTranslations("moveOutReason"),
    getTranslations("common.button"),
    getLocale().then(parseLocale),
  ]);
  const name = firstName(notice.name);
  const dayOf = (at: string) => formatDay(todayIn(notice.timeZone, new Date(at)), locale);
  const confirmed = notice.status === "confirmed";
  const open = notice.status === "sent" || (confirmed && notice.lastDay >= notice.today);
  const codes = { openCodes: notice.openCodes, maxOccupants: notice.maxOccupants, occupants: notice.occupants };
  const mates = notice.mates.map((m) => ({ name: firstName(m.name), endsOn: m.endsOn }));

  return (
    <>
      <ScreenHeader variant="sub" title={t("title")} backHref={roomPath(notice.roomId)} backLabel={tCommon("back")} />
      <Card>
        <ListRow leading={<Initial name={notice.name} />} title={notice.name} secondary={t("room", { room: notice.roomName })} />
        {notice.reason && <ListRow icon={Info} title={t("reason")} value={tReason(notice.reason)} />}
        <ListRow icon={Clock} title={t("sent")} value={dayOf(notice.sentAt)} />
        {confirmed && notice.confirmedAt && <ListRow icon={CircleCheck} title={t("confirmed")} value={dayOf(notice.confirmedAt)} />}
      </Card>

      {open && (
        <ConfirmNotice
          noticeId={notice.id}
          roomId={notice.roomId}
          roomName={notice.roomName}
          name={name}
          lastDay={notice.lastDay}
          min={notice.startsOn}
          confirmed={confirmed}
          mates={mates}
          waitingPeople={notice.waitingPeople}
          occupancyId={notice.occupancyId}
          codes={codes}
        />
      )}
      {open && confirmed && (
        <Card>
          <CancelNotice noticeId={notice.id} name={name} roomName={notice.roomName} shared={false} occupancyId={notice.occupancyId} codes={codes} />
        </Card>
      )}
      {!open && (
        <Card>
          <ListRow
            icon={CalendarClock}
            title={
              confirmed
                ? t("past", { name, day: formatDay(notice.lastDay, locale) })
                : notice.status === "withdrawn"
                  ? t("withdrawn", { name })
                  : t("cancelled")
            }
          />
        </Card>
      )}
    </>
  );
}
