import { CalendarClock, Pencil, QrCode, UserPlus } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatDayMonth, formatDayWithYear, formatRupiah } from "@/i18n/format";
import { todayIn } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type RoomDetail, roomDetail } from "@/server/rooms/detail";
import { listRoomTypes } from "@/server/rooms/room-types";
import { ArchiveRoom, RestoreRoom } from "../archive-room";
import { invitePath, newTenantInvitePath } from "../../invites/paths";
import { tenantPath } from "../../tenants/paths";
import { editRoomPath, ROOMS_PATH } from "../paths";

/** The first letter of a name on a grey disc (OwnerRoomDetail's Living here). */
function Initial({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="flex size-9 flex-none items-center justify-center rounded-full bg-surface-sunken font-display text-body font-bold text-ink">
      {firstName(name).charAt(0).toLocaleUpperCase() || "?"}
    </span>
  );
}

/** A waitlist place, 1, 2, … (OwnerRoomWaitlist). */
function Place({ n }: { n: number }) {
  return (
    <span aria-hidden="true" className="flex size-7 flex-none items-center justify-center rounded-full bg-surface-sunken text-secondary font-semibold text-ink tabular-nums">
      {n}
    </span>
  );
}

/**
 * Room detail for owners (OwnerRoomDetail, OwnerRoomWaitlist): the type with
 * its size and facilities and the rent, floor and kos, who lives there or is
 * moving in, last days and booked moves, its open codes and Invite a tenant
 * while there's space, the waitlist in order, then Manage.
 * An archived room shows Restore alone. Moves, notices and check-out come with
 * their own screens.
 */
export default async function RoomDetailPage({ params }: { params: Promise<{ roomId: string }> }) {
  const actor = await requireRole("owner");
  const { roomId } = await params;
  let room: RoomDetail;
  try {
    room = await roomDetail(actor, roomId);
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
  const leaving = room.occupants.filter((o) => o.notice || o.move);
  const shared = room.occupants.length > 1;
  const askedOn = (at: string) => formatDayMonth(todayIn(room.timeZone, new Date(at)), locale);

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
                <ListRow
                  key={o.notice.id}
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
                />
              ) : (
                <ListRow
                  key={o.move!.requestId}
                  icon={CalendarClock}
                  title={
                    shared
                      ? t("nameMovingTo", { name: o.name, room: o.move!.toRoomName, day: formatDay(o.move!.moveOn, locale) })
                      : t("movingTo", { room: o.move!.toRoomName, day: formatDay(o.move!.moveOn, locale) })
                  }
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
                  leading={<Place n={w.place} />}
                  title={w.withName ? t("waitlistWith", { name: w.name, with: w.withName }) : w.name}
                  secondary={t("waitlistFrom", { room: w.fromRoomName, date: askedOn(w.askedAt) })}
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

      <Section title={t("manage")}>
        <Card>
          <ListRow icon={Pencil} title={t("edit")} secondary={t("editHint")} href={editRoomPath(room.id)} />
          <ArchiveRoom roomId={room.id} name={room.name} empty={room.empty} />
        </Card>
      </Section>
    </>
  );
}
