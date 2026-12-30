import { CalendarClock, CalendarX, DoorOpen, KeyRound, Pencil, QrCode, UserPlus } from "lucide-react";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { Initial } from "@/components/initial";
import { ListRow } from "@/components/list-row";
import { PlaceNumber } from "@/components/place-number";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatDayMonth, formatDayWithYear, formatRupiah } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { type CheckDue, checksDue } from "@/server/checks/due";
import { NotAllowed, NotFound } from "@/server/errors";
import { type RoomDetail, roomDetail } from "@/server/rooms/detail";
import { listRoomTypes } from "@/server/rooms/room-types";
import { ConditionPhotos, RoomChecksDue } from "../../../_checks/room-sections";
import { ArchiveRoom, RestoreRoom } from "../archive-room";
import { invitePath, newTenantInvitePath } from "../../invites/paths";
import { CancelMoveIn } from "../../stays/cancel-move-in";
import { CancelNotice } from "../../stays/notice-forms";
import { checkOutPath, lastDayPath, moveRequestPath, moveTenantPath, noticePath } from "../../stays/paths";
import { checkOutable, codesOf, movable, withLastDay } from "../../stays/who";
import { tenantPath } from "../../tenants/paths";
import { editRoomPath, ROOMS_PATH } from "../paths";

/**
 * Room detail for owners (OwnerRoomDetail, OwnerRoomWaitlist): the type with
 * its size and facilities and the rent, floor and kos, a check-in or
 * check-out that's due with its button, who lives there or is
 * moving in, last days and booked moves, its open codes and Invite a tenant
 * while there's space, the waitlist in order, the photos of finished checks,
 * then Manage: Edit room, a move
 * for each person who can move, Check out, Change last day, cancelling a move-in to come, and
 * Archive. A confirmed notice can be cancelled here. Notices, booked moves and
 * the waitlist open their own screens. An archived room shows Restore alone.
 */
export default async function RoomDetailPage({ params }: { params: Promise<{ roomId: string }> }) {
  const actor = await requireRole("owner");
  const { roomId } = await params;
  let room: RoomDetail;
  let due: CheckDue[];
  try {
    [room, due] = await Promise.all([roomDetail(actor, roomId), checksDue(actor, Object.keys(actor.kos), new Date(), { roomId })]);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const [t, tInvite, tShell, tFacility, tCommon, locale] = await Promise.all([
    getTranslations("owner.rooms"),
    getTranslations("owner.invites"),
    getTranslations("shell.rooms"),
    getTranslations("facility"),
    getTranslations("common.button"),
    getLocale().then(parseLocale),
  ]);
  const header = <ScreenHeader variant="sub" title={t("roomTitle", { name: room.name })} backHref={ROOMS_PATH} backLabel={tCommon("back")} />;

  if (room.archivedOn) {
    const types = room.type.archived ? await listRoomTypes(actor, room.kosId) : [];
    return (
      <>
        {header}
        <Card>
          <RestoreRoom
            roomId={room.id}
            name={room.name}
            archivedOn={formatDayWithYear(room.archivedOn, locale)}
            archivedType={room.type.archived ? room.type.name : null}
            types={types.map(({ id, name }) => ({ id, name }))}
          />
        </Card>
      </>
    );
  }

  const about = [room.type.sizeLabel, ...room.type.facilities.map((key) => tFacility(key)), ...room.type.customFacilities].filter(Boolean).join(", ");
  const leaving = room.occupants.filter((o) => o.notice || o.move || o.endsOn);
  const shared = room.occupants.length > 1;
  const askedOn = (at: string) => formatDayMonth(todayIn(room.timeZone, new Date(at)), locale);
  const leavers = checkOutable(room.occupants);
  const arriving = room.occupants.filter((o) => o.state === "upcoming");

  return (
    <>
      {header}
      <Card>
        <ListRow
          title={room.type.name}
          secondary={about || undefined}
          amount={room.ownRent === null && room.price !== null ? formatRupiah(room.price) : undefined}
        />
        {room.ownRent !== null && room.typePrice !== null && (
          <ListRow title={t("ownRent")} secondary={t("typePays", { type: room.type.name, price: formatRupiah(room.typePrice) })} amount={formatRupiah(room.ownRent)} />
        )}
        <ListRow
          title={room.groupLabel ? t("floorIn", { floor: room.groupLabel, kos: room.kosName }) : room.kosName}
          secondary={room.status === "occupied" ? undefined : tShell(`status.${room.status}`)}
        />
      </Card>

      <RoomChecksDue due={due} base="/owner" />

      {room.occupants.length > 0 && (
        <Section title={t("livingHere")}>
          <Card>
            {room.occupants.map((o) => (
              <ListRow
                key={o.occupancyId}
                leading={<Initial name={o.name} />}
                title={o.name}
                secondary={o.state === "upcoming" ? t("movingInOn", { day: formatDay(o.startsOn, locale) }) : t("since", { date: formatDayWithYear(o.startsOn, locale) })}
                href={tenantPath(o.memberId)}
              />
            ))}
          </Card>
        </Section>
      )}

      {leaving.length > 0 && (
        <Section title={t("movingOut")}>
          <Card>
            {leaving.map((o) =>
              o.notice ? (
                <Fragment key={o.notice.id}>
                  <ListRow
                    icon={CalendarClock}
                    title={
                      shared
                        ? t("nameLastDay", { name: o.name, day: formatDay(o.notice.lastDay, locale) })
                        : t("lastDay", { day: formatDay(o.notice.lastDay, locale) })
                    }
                    secondary={
                      o.notice.confirmedAt
                        ? t("noticeConfirmed", { date: askedOn(o.notice.confirmedAt) })
                        : t("noticeSent", { date: askedOn(o.notice.sentAt) })
                    }
                    href={noticePath(o.notice.id)}
                  />
                  {o.notice.confirmedAt && <CancelNotice noticeId={o.notice.id} name={firstName(o.name)} roomName={room.name} shared={shared} occupancyId={o.occupancyId} codes={codesOf(room)} />}
                </Fragment>
              ) : o.move ? (
                <ListRow
                  key={o.move.requestId}
                  icon={CalendarClock}
                  title={
                    shared
                      ? t("nameMovingTo", { name: o.name, room: o.move.toRoomName, day: formatDay(o.move.moveOn, locale) })
                      : t("movingTo", { room: o.move.toRoomName, day: formatDay(o.move.moveOn, locale) })
                  }
                  href={moveRequestPath(o.move.requestId)}
                />
              ) : (
                // A last day from a check-out, with no notice behind it.
                <ListRow
                  key={o.occupancyId}
                  icon={CalendarClock}
                  title={shared ? t("nameLastDay", { name: o.name, day: formatDay(o.endsOn!, locale) }) : t("lastDay", { day: formatDay(o.endsOn!, locale) })}
                  secondary={t("checkedOut")}
                />
              ),
            )}
          </Card>
        </Section>
      )}

      {(room.openCodes.length > 0 || room.codesLeft > 0) && (
        <Section title={tInvite("section")}>
          <Card>
            {room.openCodes.map((code) => (
              <ListRow
                key={code.id}
                icon={QrCode}
                title={code.code}
                secondary={tInvite("codeRow", {
                  moveIn: formatDay(code.moveInOn, locale),
                  until: formatDay(todayIn(room.timeZone, new Date(code.expiresAt)), locale),
                })}
                href={invitePath(code.id)}
              />
            ))}
            {room.codesLeft > 0 && <ListRow icon={UserPlus} title={tInvite("inviteTenant")} href={newTenantInvitePath(room.id)} />}
          </Card>
        </Section>
      )}

      {room.waitlist.length > 0 && (
        <div className="flex flex-col gap-3">
          <Section title={t("waitlist")}>
            <Card>
              {room.waitlist.map((w) => (
                <ListRow
                  key={w.requestId}
                  leading={<PlaceNumber n={w.place} />}
                  title={w.withName ? t("waitlistWith", { name: w.name, with: w.withName }) : w.name}
                  secondary={t("waitlistFrom", { room: w.fromRoomName, date: askedOn(w.askedAt) })}
                  href={moveRequestPath(w.requestId)}
                />
              ))}
            </Card>
          </Section>
          {room.availableFrom && (
            <p className="px-1 text-secondary text-ink-muted">
              {t("waitlistHint", { count: room.waitlist.length, room: room.name, day: formatDay(room.availableFrom, locale) })}
            </p>
          )}
        </div>
      )}

      <ConditionPhotos checks={room.checks} timeZone={room.timeZone} base="/owner" />

      <Section title={t("manage")}>
        <Card>
          <ListRow icon={Pencil} title={t("edit")} secondary={t("editHint")} href={editRoomPath(room.id)} />
          {movable(room.occupants).map((o) => (
            <ListRow key={o.occupancyId} icon={KeyRound} title={t("moveTo", { name: firstName(o.name) })} href={moveTenantPath(room.id, o.occupancyId)} />
          ))}
          {leavers.length > 0 && (
            <ListRow icon={DoorOpen} title={leavers.length === 1 ? t("checkOutName", { name: firstName(leavers[0]!.name) }) : t("checkOut")} href={checkOutPath(room.id)} />
          )}
          {withLastDay(room.occupants).map((o) => (
            <ListRow
              key={o.occupancyId}
              icon={CalendarClock}
              title={t("changeLastDay")}
              secondary={t("changeLastDayOf", { name: firstName(o.name), day: formatDay(o.endsOn, locale) })}
              href={lastDayPath(room.id, o.occupancyId)}
            />
          ))}
          {arriving.map((o) =>
            o.arrival ? (
              <ListRow
                key={o.occupancyId}
                icon={CalendarX}
                title={t("cancelMove", { name: firstName(o.name) })}
                secondary={t("movingInOn", { day: formatDay(o.startsOn, locale) })}
                href={moveRequestPath(o.arrival.requestId)}
              />
            ) : (
              <CancelMoveIn key={o.occupancyId} occupancyId={o.occupancyId} name={firstName(o.name)} roomName={room.name} day={formatDay(o.startsOn, locale)} />
            ),
          )}
          <ArchiveRoom roomId={room.id} name={room.name} empty={room.empty} />
        </Card>
      </Section>
    </>
  );
}
