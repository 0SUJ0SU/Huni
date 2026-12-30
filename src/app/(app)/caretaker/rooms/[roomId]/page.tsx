import { CalendarClock } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { CallLink } from "@/components/call-link";
import { Card } from "@/components/card";
import { Initial } from "@/components/initial";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatPhone } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { type CheckDue, checksDue } from "@/server/checks/due";
import { NotAllowed, NotFound } from "@/server/errors";
import { type LivingHere, type RoomDetail, roomDetail } from "@/server/rooms/detail";
import { ConditionPhotos, RoomChecksDue } from "../../../_checks/room-sections";
import { CareNotAllowed } from "../../not-allowed";
import { CARE_ROOMS_PATH } from "../../paths";

/**
 * A room for caretakers (no board, after OwnerRoomDetail): the type and floor,
 * a check-in or check-out that's due with its button, who lives there or is
 * moving in with their phone and Call, any last day, and the photos of
 * finished checks. A room in a kos they aren't given
 * says so and names the owner.
 */
export default async function CareRoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const actor = await requireRole("caretaker");
  const { roomId } = await params;
  const [t, tShell, tFacility, tCommon, locale] = await Promise.all([
    getTranslations("caretaker.room"),
    getTranslations("shell"),
    getTranslations("facility"),
    getTranslations("common.button"),
    getLocale().then(parseLocale),
  ]);
  let room: RoomDetail;
  let due: CheckDue[];
  try {
    [room, due] = await Promise.all([roomDetail(actor, roomId), checksDue(actor, actor.caretakerKosIds, new Date(), { roomId })]);
  } catch (error) {
    if (error instanceof NotFound) notFound();
    if (!(error instanceof NotAllowed)) throw error;
    return <CareNotAllowed actor={actor} />;
  }

  const about = [room.type.sizeLabel, ...room.type.facilities.map((key) => tFacility(key)), ...room.type.customFacilities].filter(Boolean).join(", ");
  const living = room.occupants.filter((o) => o.state === "current");
  const arrivals = room.occupants.filter((o) => o.state === "upcoming");
  // Only a settled last day. A notice the owner hasn't confirmed can still change.
  const leaving = room.occupants.filter((o) => o.move || o.endsOn);

  const person = (o: LivingHere) => (
    <ListRow
      key={o.occupancyId}
      leading={<Initial name={o.name} />}
      title={o.name}
      secondary={o.phone ? formatPhone(o.phone) : t("noPhone")}
      action={o.phone ? <CallLink phone={o.phone} label={t("callName", { name: o.name })} text={t("call")} /> : undefined}
    />
  );

  return (
    <>
      <ScreenHeader variant="sub" title={t("title", { name: room.name })} backHref={CARE_ROOMS_PATH} backLabel={tCommon("back")} />
      <Card>
        <ListRow title={room.type.name} secondary={about || undefined} />
        <ListRow
          title={room.groupLabel ? t("floorIn", { floor: room.groupLabel, kos: room.kosName }) : room.kosName}
          secondary={room.archived ? t("archived") : tShell(`rooms.status.${room.status}`)}
        />
      </Card>

      <RoomChecksDue due={due} base="/caretaker" />

      {living.length > 0 && (
        <Section title={t("livingHere")}>
          <Card>{living.map(person)}</Card>
        </Section>
      )}

      {[...new Set(arrivals.map((o) => o.startsOn))].map((startsOn) => (
        <Section key={startsOn} title={t("movingInOn", { day: formatDay(startsOn, locale) })}>
          <Card>{arrivals.filter((o) => o.startsOn === startsOn).map(person)}</Card>
        </Section>
      ))}

      {leaving.length > 0 && (
        <Section title={t("movingOut")}>
          <Card>
            {leaving.map((o) => (
              <ListRow
                key={o.occupancyId}
                icon={CalendarClock}
                title={
                  o.move
                    ? t("movingTo", { name: firstName(o.name), room: o.move.toRoomName })
                    : t("lastDay", { name: firstName(o.name) })
                }
                value={formatDay(o.move ? o.move.moveOn : o.endsOn!, locale)}
              />
            ))}
          </Card>
        </Section>
      )}

      <ConditionPhotos checks={room.checks} timeZone={room.timeZone} base="/caretaker" />
    </>
  );
}
