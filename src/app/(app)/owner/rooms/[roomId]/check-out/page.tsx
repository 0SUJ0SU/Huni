import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type RoomDetail, roomDetail } from "@/server/rooms/detail";
import { CheckOutForm } from "../../../stays/check-out-form";
import { checkOutable, codesOf } from "../../../stays/who";
import { roomPath } from "../../paths";

/**
 * Check out (OwnerCheckOut), from room detail's Manage: everyone living here
 * with no last day and no move booked. With nobody left to check out, back to
 * the room.
 */
export default async function CheckOutPage({ params }: { params: Promise<{ roomId: string }> }) {
  const actor = await requireRole("owner");
  const { roomId } = await params;
  let room: RoomDetail;
  try {
    room = await roomDetail(actor, roomId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const leavers = checkOutable(room.occupants);
  if (leavers.length === 0 || room.archived) redirect(roomPath(room.id));
  const [t, tCommon] = await Promise.all([getTranslations("owner.checkOut"), getTranslations("common.button")]);
  // The room's waitlist hears when the stay ends. Each request counts its movers.
  const waitingPeople = room.waitlist.filter((w) => w.status === "waiting").reduce((n, w) => n + (w.withName ? 2 : 1), 0);

  return (
    <>
      <ScreenHeader variant="sub" title={t("title")} backHref={roomPath(room.id)} backLabel={tCommon("back")} />
      <CheckOutForm
        roomId={room.id}
        roomName={room.name}
        today={room.today}
        leavers={leavers.map((o) => ({ occupancyId: o.occupancyId, tenancyId: o.tenancyId, name: firstName(o.name), fullName: o.name, startsOn: o.startsOn }))}
        people={room.occupants.map((o) => ({ occupancyId: o.occupancyId, tenancyId: o.tenancyId, name: firstName(o.name), endsOn: o.endsOn }))}
        waitingPeople={waitingPeople}
        codes={codesOf(room)}
      />
    </>
  );
}
