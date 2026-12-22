import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { kosOptions } from "@/server/kos/selection";
import { can } from "@/server/permissions/can";
import { NewTypeForm } from "../new-type-form";
import { ROOM_TYPES_PATH } from "../paths";

/** New room type, for the kos Room types had chosen. A kos that isn't the owner's, or is archived, goes back to the list. */
export default async function NewRoomTypePage({ searchParams }: { searchParams: Promise<{ kos?: string }> }) {
  const actor = await requireRole("owner");
  const { kos } = await searchParams;
  const options = await kosOptions(actor);
  if (!kos || !options.some((o) => o.id === kos) || !can(actor, "roomType.create", kos)) redirect(ROOM_TYPES_PATH);
  const [t, tCommon] = await Promise.all([getTranslations("owner.roomTypes"), getTranslations("common.button")]);
  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader variant="sub" title={t("newTitle")} backHref={ROOM_TYPES_PATH} backLabel={tCommon("back")} />
      <NewTypeForm kosId={kos} />
    </div>
  );
}
