import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { Initial } from "@/components/initial";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { addDays, maxDate } from "@/lib/dates";
import { firstName } from "@/lib/first-name";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type RoomDetail, roomDetail } from "@/server/rooms/detail";
import { moveTargets } from "@/server/stays/read";
import { MoveTenantForm } from "../../../stays/move-tenant-form";
import { movable } from "../../../stays/who";
import { roomPath } from "../../paths";

/**
 * Move a tenant (OwnerMoveTenant), from room detail's Manage: who, the rooms
 * of this kos free on the move date, the rent there, the date, and the other
 * occupant too when two share. Anyone who can't be moved now goes back to the
 * room, where the row is gone.
 */
export default async function MoveTenantPage({ params, searchParams }: { params: Promise<{ roomId: string }>; searchParams: Promise<{ who?: string }> }) {
  const actor = await requireRole("owner");
  const [{ roomId }, { who }] = await Promise.all([params, searchParams]);
  let room: RoomDetail;
  try {
    room = await roomDetail(actor, roomId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const can = movable(room.occupants);
  const occupant = can.find((o) => o.occupancyId === who);
  if (!occupant || room.archived) redirect(roomPath(room.id));
  const mate = can.find((o) => o.tenancyId === occupant.tenancyId && o.occupancyId !== occupant.occupancyId) ?? null;
  const [t, tCommon, targets] = await Promise.all([getTranslations("owner.moveTenant"), getTranslations("common.button"), moveTargets(actor, room.kosId, room.id)]);
  const name = firstName(occupant.name);
  // A move starts after they moved in here, and never before today.
  const min = maxDate(room.today, addDays(occupant.startsOn, 1));

  return (
    <>
      <ScreenHeader variant="sub" title={t("title", { name })} backHref={roomPath(room.id)} backLabel={tCommon("back")} />
      <Card>
        <ListRow
          leading={<Initial name={occupant.name} />}
          title={occupant.name}
          secondary={mate ? t("roomWith", { room: room.name, name: firstName(mate.name) }) : t("room", { room: room.name })}
        />
      </Card>
      <MoveTenantForm roomId={room.id} occupancyId={occupant.occupancyId} name={name} mate={mate ? firstName(mate.name) : null} targets={targets} min={min} />
    </>
  );
}
