import { Calendar, CalendarClock, Clock } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Note } from "@/components/note";
import { PlaceNumber } from "@/components/place-number";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatRupiah } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { NotAllowed, NotFound } from "@/server/errors";
import { tenantRoomDetail, type TenantRoomDetail } from "@/server/rooms/browse";
import { ConditionPhotos } from "../../../_checks/room-sections";
import { AskToMove } from "../../_rooms/ask-to-move";
import { KOS_PATH, roomPath, roomTypePath } from "../../_rooms/paths";
import { PriceCard } from "../../_rooms/price-card";
import { WithdrawRequest } from "../../_rooms/withdraw-request";
import { roomWords } from "../../_rooms/words";
import { requireTabTenant } from "../../tab-actor";

/**
 * One room for a tenant. Their own shows a move that's booked or asked for,
 * and the photos of their stay's finished checks.
 * Another shows its price, what's in it and what moving means, with Ask to
 * move or Join the waitlist (RoomDetail). Once they've asked for it, it shows
 * their request (MoveRequestSent).
 */
export default async function TenantRoom({ params }: { params: Promise<{ roomId: string }> }) {
  const actor = await requireTabTenant();
  const { roomId } = await params;
  let room: TenantRoomDetail;
  try {
    room = await tenantRoomDetail(actor, roomId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const locale = parseLocale(await getLocale());
  const [tCommon, words] = await Promise.all([getTranslations("common.button"), roomWords(locale)]);
  const { t } = words;
  const { type, request, from } = room;
  const owner = actor.ownerName ?? "unknown";
  const header = (
    <ScreenHeader variant="sub" title={t("room", { room: room.name })} backHref={room.yours ? KOS_PATH : roomTypePath(type.id)} backLabel={tCommon("back")} />
  );

  if (request && request.toRoomId === room.id) {
    const asked = formatDay(todayIn(room.timeZone, new Date(request.askedAt)), locale);
    const other = request.otherName ? firstName(request.otherName) : null;
    const askedLine = other === null ? t("asked", { day: asked }) : request.mine ? t("askedWith", { name: other, day: asked }) : t("askedByOther", { name: other, day: asked });
    const booked = request.status === "approved" && request.moveOn !== null;
    return (
      <>
        {header}
        <Card>
          <ListRow title={type.name} secondary={words.about(type)} amount={formatRupiah(room.price)} />
          {!booked && <ListRow icon={Calendar} title={words.availability(room.availability)} />}
        </Card>
        <Section title={booked ? t("yourMove") : t("yourRequest")}>
          <Card>
            {booked ? (
              <ListRow icon={CalendarClock} title={t("moveHere", { day: formatDay(request.moveOn!, locale) })} secondary={t("askOwner", { owner })} />
            ) : request.status === "waiting" ? (
              <>
                <ListRow leading={<PlaceNumber n={request.place} />} title={t("place", { place: request.place })} secondary={askedLine} />
                <ListRow icon={Clock} title={t("decidesOnceFree", { owner, room: room.name })} secondary={t("inInbox")} />
              </>
            ) : (
              <>
                <ListRow icon={Clock} title={t("waitingForAnswer", { owner })} secondary={askedLine} />
                <ListRow icon={Calendar} title={t("setsDate", { owner })} secondary={t("inInbox")} />
              </>
            )}
          </Card>
        </Section>
        {!booked && <p className="px-1 text-secondary text-ink-muted">{t("rentWouldBe", { room: room.name, price: formatRupiah(room.price) })}</p>}
        {!booked && !request.mine && other && <Note kind="info">{t("onlyOtherWithdraws", { name: other })}</Note>}
        {!booked && request.mine && <WithdrawRequest requestId={request.id} roomName={room.name} waiting={request.status === "waiting"} />}
      </>
    );
  }

  const facilities = words.facilities(type);
  const difference = from?.rent != null ? room.price - from.rent : null;
  const perMonth =
    from === null || difference === null
      ? t("perMonth")
      : difference === 0
        ? t("perMonthSame", { room: from.name })
        : t(difference < 0 ? "perMonthLess" : "perMonthMore", { amount: formatRupiah(Math.abs(difference)), room: from.name });
  const canAsk = from !== null && request === null && !room.leaving;
  const roommate = room.roommate ? { memberId: room.roommate.memberId, name: firstName(room.roommate.name) } : null;
  const roomForBoth = type.maxOccupants > 1;

  return (
    <>
      {header}
      <PriceCard
        label={room.groupLabel ? t("typeRoomFloor", { type: type.name, floor: room.groupLabel }) : t("typeRoom", { type: type.name })}
        price={room.price}
        detail={perMonth}
      />
      {request && (
        <Section title={request.status === "approved" ? t("yourMove") : t("yourRequest")}>
          <Card>
            <ListRow
              icon={CalendarClock}
              title={
                request.status === "approved" && request.moveOn
                  ? t("movingTo", { room: request.toRoomName, day: formatDay(request.moveOn, locale) })
                  : request.mine || !request.otherName
                    ? t("askedFor", { room: request.toRoomName })
                    : t("otherAskedFor", { name: firstName(request.otherName), room: request.toRoomName })
              }
              secondary={request.status === "approved" ? t("askOwner", { owner }) : t("oneAtATime")}
              href={roomPath(request.toRoomId)}
            />
          </Card>
        </Section>
      )}
      <Section title={t("theRoom")}>
        <Card>
          {!room.yours && <ListRow title={t("available")} secondary={words.availability(room.availability)} />}
          {type.sizeLabel && <ListRow title={t("size")} secondary={type.sizeLabel} />}
          {facilities && <ListRow title={t("facilities")} secondary={facilities} />}
        </Card>
      </Section>
      <ConditionPhotos checks={room.checks} timeZone={room.timeZone} base="/tenant" />
      {canAsk && (
        <>
          <Section title={t("ifYouMove", { room: from.name })}>
            <Card>
              <ListRow title={room.waitlist ? t("decidesOnceFree", { owner, room: room.name }) : t("approvesFirst", { owner })} secondary={t("inInbox")} />
              <ListRow title={t("setsDate", { owner })} secondary={t("rentSplit")} />
              {roommate && !roomForBoth && <ListRow title={t("staysBehind", { name: roommate.name, room: from.name })} secondary={t("forOne", { room: room.name })} />}
            </Card>
          </Section>
          <AskToMove roomId={room.id} roomName={room.name} waitlist={room.waitlist} roommate={roomForBoth ? roommate : null} />
        </>
      )}
      {from !== null && request === null && room.leaving && <Note kind="info">{t("leaving", { room: from.name })}</Note>}
    </>
  );
}
