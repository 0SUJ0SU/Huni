import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { Initial } from "@/components/initial";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { parseLocale } from "@/i18n/config";
import { formatDay } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type RoomDetail, roomDetail } from "@/server/rooms/detail";
import { CheckOutForm } from "../../../stays/check-out-form";
import { codesOf, withLastDay } from "../../../stays/who";
import { roomPath } from "../../paths";

/**
 * Change last day, from room detail's Manage, for someone living here who has
 * one. No board: it's Check out with who it's about on top, as Move a tenant
 * has. Anyone without a last day to change goes back to the room.
 */
export default async function LastDayPage({ params, searchParams }: { params: Promise<{ roomId: string }>; searchParams: Promise<{ who?: string }> }) {
  const actor = await requireRole("owner");
  const [{ roomId }, { who }] = await Promise.all([params, searchParams]);
  let room: RoomDetail;
  try {
    room = await roomDetail(actor, roomId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const leaver = withLastDay(room.occupants).find((o) => o.occupancyId === who);
  if (!leaver || room.archived) redirect(roomPath(room.id));
  const [t, tCommon, locale] = await Promise.all([getTranslations("owner.checkOut"), getTranslations("common.button"), getLocale().then(parseLocale)]);
  const waitingPeople = room.waitlist.filter((w) => w.status === "waiting").reduce((n, w) => n + (w.withName ? 2 : 1), 0);

  return (
    <>
      <ScreenHeader variant="sub" title={t("changeTitle")} backHref={roomPath(room.id)} backLabel={tCommon("back")} />
      <Card>
        <ListRow leading={<Initial name={leaver.name} />} title={leaver.name} secondary={t("changeWho", { room: room.name, day: formatDay(leaver.endsOn, locale) })} />
      </Card>
      <CheckOutForm
        roomId={room.id}
        roomName={room.name}
        today={room.today}
        leavers={[{ occupancyId: leaver.occupancyId, tenancyId: leaver.tenancyId, name: firstName(leaver.name), fullName: leaver.name, startsOn: leaver.startsOn }]}
        people={room.occupants.map((o) => ({ occupancyId: o.occupancyId, tenancyId: o.tenancyId, name: firstName(o.name), endsOn: o.endsOn }))}
        waitingPeople={waitingPeople}
        codes={codesOf(room)}
        savedLastDay={leaver.endsOn}
      />
    </>
  );
}
