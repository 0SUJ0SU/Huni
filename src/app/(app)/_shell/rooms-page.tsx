import { DoorClosed } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import type { Actor } from "@/server/permissions/can";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { roomsOf } from "@/server/shell/rooms";
import { KosSwitcher } from "./kos-switcher";
import { RoomsList } from "./rooms-list";

/**
 * Rooms for owners and caretakers, one kos at a time, its rooms by floor, read
 * only. There's no "All kos" chip: with All selected elsewhere, it shows the
 * first kos. Owners see each room's status, caretakers the names only.
 */
export async function RoomsPage({ actor, noKos }: { actor: Actor; noKos?: React.ReactNode }) {
  const [t, choice] = await Promise.all([getTranslations("shell"), currentKosChoice(actor)]);
  const kos = singleKos(choice);
  const owner = actor.role === "owner";
  const groups = kos ? await roomsOf(actor, kos.id) : [];
  const empty = owner ? "ownerRooms" : "careRooms";
  return (
    <>
      <ScreenHeader variant="tab" title={t("tabs.rooms")} below={<KosSwitcher choice={choice} withAll={false} selected={kos?.id ?? null} />} />
      {!kos ? (
        noKos
      ) : groups.length ? (
        <RoomsList groups={groups} showStatus={owner} />
      ) : (
        <EmptyState icon={DoorClosed} title={t(`empty.${empty}.title`, { kos: kos.name })} text={t(`empty.${empty}.text`)} />
      )}
    </>
  );
}
