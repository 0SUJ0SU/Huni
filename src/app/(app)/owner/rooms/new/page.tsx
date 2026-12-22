import { BedDouble } from "lucide-react";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { kosOptions } from "@/server/kos/selection";
import { can } from "@/server/permissions/can";
import { listRoomTypes } from "@/server/rooms/room-types";
import { roomsTab } from "@/server/shell/rooms";
import { newRoomTypePath } from "../../room-types/paths";
import { AddRoomsForm } from "../add-rooms-form";
import { ROOMS_PATH } from "../paths";

/**
 * Add rooms, for the kos Rooms had chosen. Every room needs a type, so a kos
 * without one points to New room type. A kos that isn't the owner's, or is
 * archived, goes back to Rooms.
 */
export default async function AddRoomsPage({ searchParams }: { searchParams: Promise<{ kos?: string }> }) {
  const actor = await requireRole("owner");
  const { kos } = await searchParams;
  const options = await kosOptions(actor);
  if (!kos || !options.some((o) => o.id === kos) || !can(actor, "room.create", kos)) redirect(ROOMS_PATH);
  const [t, tCommon, types, tab] = await Promise.all([
    getTranslations("owner.rooms"),
    getTranslations("common.button"),
    listRoomTypes(actor, kos),
    roomsTab(actor, kos),
  ]);
  const header = <ScreenHeader variant="sub" title={t("addTitle")} backHref={ROOMS_PATH} backLabel={tCommon("back")} />;
  if (types.length === 0) {
    return (
      <>
        {header}
        <EmptyState
          icon={BedDouble}
          title={t("noTypesTitle")}
          text={t("noTypesText")}
          action={<Button href={newRoomTypePath(kos)}>{t("newType")}</Button>}
        />
      </>
    );
  }
  return (
    <>
      {header}
      <AddRoomsForm
        kosId={kos}
        types={types.map((type) => ({ id: type.id, name: type.name, price: type.price! }))}
        existing={tab.groups.flatMap((g) => g.rooms.map((r) => r.name))}
        floors={tab.groups.flatMap((g) => (g.label ? [g.label] : []))}
      />
    </>
  );
}
