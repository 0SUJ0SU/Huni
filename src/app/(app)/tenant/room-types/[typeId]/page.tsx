import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatRupiah } from "@/i18n/format";
import { kosRooms } from "@/server/rooms/browse";
import { PriceCard } from "../../_rooms/price-card";
import { KOS_PATH, roomPath } from "../../_rooms/paths";
import { roomWords } from "../../_rooms/words";
import { requireTabTenant } from "../../tab-actor";

/**
 * One room type and its rooms, with when each is free. It has no board: the
 * Kos board links a type to a single room, and most types have several. The
 * price and rows follow RoomDetail. Before move-in only your own room is listed.
 */
export default async function TenantRoomType({ params }: { params: Promise<{ typeId: string }> }) {
  const actor = await requireTabTenant();
  const { typeId } = await params;
  const locale = parseLocale(await getLocale());
  const [tCommon, words, kos] = await Promise.all([getTranslations("common.button"), roomWords(locale), kosRooms(actor)]);
  const type = kos.types.find((x) => x.id === typeId);
  if (!type) notFound();
  const { t } = words;
  const facilities = words.facilities(type);
  return (
    <>
      <ScreenHeader variant="sub" title={t("typeRoom", { type: type.name })} backHref={KOS_PATH} backLabel={tCommon("back")} />
      <PriceCard price={type.price} detail={t("perMonth")} />
      {(type.sizeLabel || facilities) && (
        <Section title={t("theRoom")}>
          <Card>
            {type.sizeLabel && <ListRow title={t("size")} secondary={type.sizeLabel} />}
            {facilities && <ListRow title={t("facilities")} secondary={facilities} />}
          </Card>
        </Section>
      )}
      {type.rooms.length > 0 && (
        <Section title={t("rooms")}>
          <Card>
            {type.rooms.map((r) => (
              <ListRow
                key={r.id}
                title={t("room", { room: r.name })}
                secondary={r.yours ? t("yourRoom") : words.availability(r.availability)}
                value={r.ownRent !== null && !r.yours ? formatRupiah(r.ownRent) : undefined}
                href={roomPath(r.id)}
              />
            ))}
          </Card>
        </Section>
      )}
    </>
  );
}
