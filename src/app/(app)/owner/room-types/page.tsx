import { BedDouble, Plus } from "lucide-react";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { Icon } from "@/components/icon";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { StickyActions } from "@/components/sticky-actions";
import { parseLocale } from "@/i18n/config";
import { formatDayMonth, formatRupiah } from "@/i18n/format";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { listRoomTypes } from "@/server/rooms/room-types";
import { KosSwitcher } from "../../_shell/kos-switcher";
import { KOS_LIST_PATH } from "../kos/paths";
import { newRoomTypePath, roomTypePath } from "./paths";

/**
 * Room types (OwnerRoomTypes), one kos at a time with the switcher: each type
 * with the price new tenants pay now, its room count, and when current
 * tenants start paying a pending change. "New room type" stays at the bottom.
 */
export default async function RoomTypesPage() {
  const actor = await requireRole("owner");
  const [t, tCommon, locale, choice] = await Promise.all([getTranslations("owner.roomTypes"), getTranslations("common.button"), getLocale(), currentKosChoice(actor)]);
  const kos = singleKos(choice);
  if (!kos) redirect(KOS_LIST_PATH);
  const types = await listRoomTypes(actor, kos.id);
  return (
    <>
      <ScreenHeader
        variant="sub"
        title={t("title")}
        backHref="/owner/rooms"
        backLabel={tCommon("back")}
        below={<KosSwitcher choice={choice} withAll={false} selected={kos.id} />}
      />
      {types.length > 0 ? (
        <Card>
          {types.map((type) => (
            <ListRow
              key={type.id}
              title={type.name}
              secondary={
                type.pendingChange
                  ? t("roomsPending", { count: type.rooms, date: formatDayMonth(type.pendingChange.fromDate, parseLocale(locale)) })
                  : t("rooms", { count: type.rooms })
              }
              amount={type.price === null ? undefined : formatRupiah(type.price)}
              href={roomTypePath(type.id)}
            />
          ))}
        </Card>
      ) : (
        <EmptyState icon={BedDouble} title={t("emptyTitle")} text={t("emptyText")} />
      )}
      <StickyActions>
        <Button href={newRoomTypePath(kos.id)} className="flex-1 shadow-float">
          <Icon icon={Plus} />
          {t("new")}
        </Button>
      </StickyActions>
    </>
  );
}
