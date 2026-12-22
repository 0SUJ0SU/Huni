import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type RoomDetail, roomDetail } from "@/server/rooms/detail";
import { listRoomTypes } from "@/server/rooms/room-types";
import { roomRentImpact } from "@/server/rooms/rooms";
import { EditRoomForm } from "../../edit-room-form";
import { roomPath } from "../../paths";

/** Edit room (OwnerEditRoom). An archived room can't be edited, so it goes back to the room, which offers Restore. */
export default async function EditRoomPage({ params }: { params: Promise<{ roomId: string }> }) {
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
  const [t, tStatus, tCommon, types, { today, defaultFrom }] = await Promise.all([
    getTranslations("owner.rooms"),
    getTranslations("shell.rooms.status"),
    getTranslations("common.button"),
    listRoomTypes(actor, room.kosId),
    roomRentImpact(actor, room.id, {}),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader variant="sub" title={t("editTitle", { name: room.name })} backHref={roomPath(room.id)} backLabel={tCommon("back")} />
      <EditRoomForm
        roomId={room.id}
        initial={{ name: room.name, roomTypeId: room.type.id, groupLabel: room.groupLabel ?? "", ownRent: room.ownRent, status: room.manualStatus }}
        types={types.map((type) => ({ id: type.id, name: type.name, price: type.price! }))}
        locked={room.empty ? null : tStatus(room.status)}
        today={today}
        defaultFrom={defaultFrom}
      />
    </div>
  );
}
