import { CalendarClock, DoorClosed, HeartHandshake, Phone } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { buttonClass } from "@/components/button-class";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatDayWithYear, formatPhone } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type TenantDetail, tenantDetail } from "@/server/tenants/read";
import { roomPath } from "../../rooms/paths";
import { moveRequestPath, noticePath } from "../../stays/paths";
import { TENANTS_PATH } from "../paths";

/**
 * Tenant detail (OwnerTenantDetail): phone with Call, the emergency contact,
 * and the room with since when, when they move in, or the day they moved out.
 * Then a last day, a booked move or a move request, each opening its screen.
 * Billing and Extras wait for Phase 2.
 */
export default async function TenantDetailPage({ params }: { params: Promise<{ memberId: string }> }) {
  const actor = await requireRole("owner");
  const { memberId } = await params;
  let tenant: TenantDetail;
  try {
    tenant = await tenantDetail(actor, memberId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const [t, tCommon, locale] = await Promise.all([getTranslations("owner.tenants"), getTranslations("common.button"), getLocale().then(parseLocale)]);
  const mate = tenant.sharedWith ? firstName(tenant.sharedWith) : null;
  const roomSecondary =
    tenant.state === "upcoming"
      ? t("movesIn", { day: formatDay(tenant.startsOn, locale) })
      : tenant.state === "former" && tenant.endsOn
        ? t("movedOut", { date: formatDayWithYear(tenant.endsOn, locale) })
        : t("since", { date: formatDayWithYear(tenant.startsOn, locale) });
  const { emergency, notice, move, request } = tenant;
  // A notice's dates are moments, shown as the kos's own day.
  const dayOf = (at: string) => formatDayWithYear(todayIn(tenant.timeZone, new Date(at)), locale);

  return (
    <>
      <ScreenHeader variant="sub" title={tenant.name} backHref={TENANTS_PATH} backLabel={tCommon("back")} />
      <Card>
        {tenant.phone ? (
          <ListRow
            icon={Phone}
            title={formatPhone(tenant.phone)}
            secondary={t("phone")}
            action={
              <a href={`tel:${tenant.phone}`} aria-label={t("callName", { name: tenant.name })} className={buttonClass({ variant: "white", edge: true, className: "h-9 min-w-0 flex-none px-4" })}>
                {t("call")}
              </a>
            }
          />
        ) : (
          <ListRow icon={Phone} title={t("noPhone")} />
        )}
        {emergency && (
          <ListRow
            icon={HeartHandshake}
            title={emergency.name && emergency.relation ? t("emergency", { name: emergency.name, relation: emergency.relation }) : (emergency.name ?? formatPhone(emergency.phone!))}
            secondary={emergency.phone && emergency.name ? t("emergencyLine", { phone: formatPhone(emergency.phone) }) : t("emergencyNoPhone")}
          />
        )}
        <ListRow
          icon={DoorClosed}
          title={mate ? t("roomTitleWith", { room: tenant.roomName, name: mate }) : t("roomTitle", { room: tenant.roomName })}
          secondary={roomSecondary}
          href={roomPath(tenant.roomId)}
        />
      </Card>
      {(notice || move || request) && (
        <Card>
          {notice && (
            <ListRow
              icon={CalendarClock}
              title={t("lastDay", { day: formatDay(notice.lastDay, locale) })}
              secondary={notice.confirmedAt ? t("noticeConfirmed", { date: dayOf(notice.confirmedAt) }) : t("noticeSent", { date: dayOf(notice.sentAt) })}
              href={noticePath(notice.id)}
            />
          )}
          {move && (
            <ListRow icon={CalendarClock} title={t("movingTo", { room: move.toRoomName, day: formatDay(move.moveOn, locale) })} href={moveRequestPath(move.requestId)} />
          )}
          {request && (
            <ListRow
              icon={CalendarClock}
              title={request.status === "waiting" ? t("waiting", { room: request.toRoomName }) : t("asked", { room: request.toRoomName })}
              href={moveRequestPath(request.id)}
            />
          )}
        </Card>
      )}
    </>
  );
}
