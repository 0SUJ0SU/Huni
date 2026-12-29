import { CalendarClock, Clock, KeyRound } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { Initial } from "@/components/initial";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { INTL_LOCALE, parseLocale } from "@/i18n/config";
import { formatDay, formatDayWithYear, formatRupiah } from "@/i18n/format";
import { addDays, maxDate, todayIn } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type MoveRequestDetail, moveRequestDetail, type RoomNow } from "@/server/stays/read";
import { roomPath } from "../../rooms/paths";
import { CancelMove, DecideMove } from "../../stays/decide-move";

/** The room's status in words. Someone living there has a date to show too. */
const ROOM_NOW: Record<RoomNow, "freeNow" | "upcoming" | "codeHeld" | "reserved" | "repair" | undefined> = {
  vacant: "freeNow",
  upcoming: "upcoming",
  code: "codeHeld",
  reserved: "reserved",
  maintenance: "repair",
  occupied: undefined,
};

/**
 * Move request (OwnerMoveRequest): who asks, from which room and since when,
 * the room they want with its type, its status now and its rent for new
 * tenants, and when they asked. While it's open: a move date, Approve and
 * Decline. Once approved and before the date: Cancel move. Otherwise what
 * became of it.
 */
export default async function MoveRequestPage({ params }: { params: Promise<{ requestId: string }> }) {
  const actor = await requireRole("owner");
  const { requestId } = await params;
  let request: MoveRequestDetail;
  try {
    request = await moveRequestDetail(actor, requestId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const [t, tCommon, locale] = await Promise.all([getTranslations("owner.moves"), getTranslations("common.button"), getLocale().then(parseLocale)]);
  const { today, freeFrom } = request;
  const open = request.status === "waiting" || request.status === "pending";
  const booked = request.status === "approved" && request.moveOn !== null && request.moveOn > today;
  const moved = request.status === "done" || (request.status === "approved" && !booked);
  const movers = request.withName ? [request.name, request.withName] : [request.name];
  const names = new Intl.ListFormat(INTL_LOCALE[locale], { type: "conjunction" }).format(movers.map(firstName));
  // A move starts after they moved in where they are, and never before today.
  const min = request.since ? maxDate(today, addDays(request.since, 1)) : today;

  return (
    <>
      <ScreenHeader variant="sub" title={t("title")} backHref={roomPath(request.toRoomId)} backLabel={tCommon("back")} />
      <Card>
        <ListRow
          leading={<Initial name={request.name} />}
          title={request.name}
          secondary={
            request.since
              ? t("fromSince", { room: request.fromRoomName, date: formatDayWithYear(request.since, locale) })
              : t("fromRoom", { room: request.fromRoomName })
          }
        />
        <ListRow
          icon={KeyRound}
          title={request.withName ? t("wantsWith", { room: request.toRoomName, name: request.withName }) : t("wants", { room: request.toRoomName })}
          secondary={
            !open
              ? request.toTypeName
              : ROOM_NOW[request.toRoomNow] !== undefined
                ? t(ROOM_NOW[request.toRoomNow]!, { type: request.toTypeName })
                : freeFrom === null
                  ? t("notFree", { type: request.toTypeName })
                  : t("freeFrom", { type: request.toTypeName, day: formatDay(freeFrom, locale) })
          }
          amount={formatRupiah(request.price)}
        />
        <ListRow icon={Clock} title={t("asked")} value={formatDay(todayIn(request.timeZone, new Date(request.askedAt)), locale)} />
      </Card>

      {open && (
        <DecideMove
          requestId={request.id}
          toRoomId={request.toRoomId}
          toRoomName={request.toRoomName}
          name={firstName(request.name)}
          defaultMoveOn={maxDate(freeFrom ?? today, min)}
          min={min}
        />
      )}
      {booked && (
        <Card>
          <ListRow icon={CalendarClock} title={t("approved", { day: formatDay(request.moveOn!, locale) })} />
          <CancelMove requestId={request.id} fromRoomId={request.fromRoomId} fromRoomName={request.fromRoomName} names={names} count={movers.length} />
        </Card>
      )}
      {moved && request.moveOn && (
        <Card>
          <ListRow icon={CalendarClock} title={t("done", { room: request.toRoomName, day: formatDay(request.moveOn, locale) })} />
        </Card>
      )}
      {request.status === "declined" && (
        <Card>
          <ListRow icon={CalendarClock} title={t("declined")} />
        </Card>
      )}
      {request.status === "withdrawn" && (
        <Card>
          <ListRow icon={CalendarClock} title={t("withdrawn", { name: firstName(request.name) })} />
        </Card>
      )}
    </>
  );
}
