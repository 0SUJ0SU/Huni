import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type RoomDetail, roomDetail } from "@/server/rooms/detail";
import { NewInviteForm } from "../../../invites/invite-forms";
import { invitePath } from "../../../invites/paths";
import { InviteRoomCard } from "../../../invites/room-card";
import { roomPath } from "../../paths";

/**
 * Invite a tenant before there's a code: the move-in date, then "Make invite
 * code", which opens the code. A room whose last space an open code already
 * holds opens that code instead.
 */
export default async function NewInvitePage({ params }: { params: Promise<{ roomId: string }> }) {
  const actor = await requireRole("owner");
  const { roomId } = await params;
  let room: RoomDetail;
  try {
    room = await roomDetail(actor, roomId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  if (room.archived) redirect(roomPath(room.id));
  const latest = room.openCodes.at(-1);
  if (room.codesLeft === 0 && latest) redirect(invitePath(latest.id));
  const [t, tCommon] = await Promise.all([getTranslations("owner.invites"), getTranslations("common.button")]);
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader variant="sub" title={t("title", { room: room.name })} backHref={roomPath(room.id)} backLabel={tCommon("back")} />
      <InviteRoomCard name={room.name} typeName={room.type.name} groupLabel={room.groupLabel} price={room.price} />
      <NewInviteForm roomId={room.id} today={room.today} />
    </div>
  );
}
