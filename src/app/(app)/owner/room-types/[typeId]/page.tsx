import { Archive } from "lucide-react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { kosOptions } from "@/server/kos/selection";
import { priceChangeImpact, type RoomTypeDetail, roomTypeDetail } from "@/server/rooms/room-types";
import { ROOM_TYPES_PATH } from "../paths";
import { ArchiveType } from "../archive-type";
import { TypeForm } from "../type-form";

/**
 * The Room type page (OwnerRoomType). Electricity and deposit wait for Phase
 * 2. Archive sits at the foot. An archived type can't change, so it says so.
 */
export default async function RoomTypePage({ params }: { params: Promise<{ typeId: string }> }) {
  const actor = await requireRole("owner");
  const { typeId } = await params;
  let type: RoomTypeDetail;
  try {
    type = await roomTypeDetail(actor, typeId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const [tCommon, tRefusal] = await Promise.all([getTranslations("common.button"), getTranslations("refusal")]);
  const header = <ScreenHeader variant="sub" title={type.name} backHref={ROOM_TYPES_PATH} backLabel={tCommon("back")} />;
  if (type.archived) {
    return (
      <>
        {header}
        <EmptyState icon={Archive} title={tRefusal("type-archived")} />
      </>
    );
  }

  // The default date comes from the kos's today, so the impact is read twice: once for it, once at it.
  const { defaultFrom, today } = await priceChangeImpact(actor, typeId);
  const [impact, options] = await Promise.all([priceChangeImpact(actor, typeId, defaultFrom), kosOptions(actor)]);
  return (
    <>
      {header}
      <TypeForm
        typeId={type.id}
        kosId={type.kosId}
        kosOptions={options.map(({ id, name }) => ({ id, name }))}
        initial={{
          name: type.name,
          sizeLabel: type.sizeLabel ?? "",
          maxOccupants: type.maxOccupants,
          facilities: type.facilities,
          customFacilities: type.customFacilities,
        }}
        price={{
          price: type.price!,
          pending: type.pendingChange,
          today,
          defaultFrom,
          impact: { tenants: impact.tenants, ownRent: impact.roomsWithOwnRent.map((r) => r.name) },
        }}
        archive={<ArchiveType typeId={type.id} name={type.name} rooms={type.rooms.length} />}
      />
    </>
  );
}
