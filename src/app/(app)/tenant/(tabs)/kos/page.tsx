import { MapPin } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { IconLink } from "@/components/icon-button";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDayMonth, formatList, formatRupiah } from "@/i18n/format";
import { typeLine } from "@/lib/type-line";
import { type BrowseType, kosRooms } from "@/server/rooms/browse";
import { roomPath, roomTypePath } from "../../_rooms/paths";
import { roomWords } from "../../_rooms/words";
import { requireTabTenant } from "../../tab-actor";

/**
 * The Kos tab (Kos): your room and the kos, then every room type with its
 * price. Before move-in the types say what they have instead of what's free.
 * Wi-Fi, facilities, rules and who to call join it in later phases.
 */
export default async function TenantKos() {
  const actor = await requireTabTenant();
  const locale = parseLocale(await getLocale());
  const [tShell, words, kos] = await Promise.all([getTranslations("shell"), roomWords(locale), kosRooms(actor)]);
  const { t } = words;
  const { yourRoom } = kos;
  const yourType = kos.types.find((type) => type.rooms.some((r) => r.yours));

  const line = (type: BrowseType) => {
    if (actor.tenantState !== "current") return words.about(type);
    const says = typeLine(type.rooms);
    switch (says.kind) {
      case "yours":
        return t("yourRoomIs", { room: says.room });
      case "free":
        return says.rooms.length > 2 ? t("manyFree", { count: says.rooms.length }) : t("areFree", { count: says.rooms.length, rooms: formatList(says.rooms, locale) });
      case "from":
        return t("isFreeFrom", { room: says.room, date: formatDayMonth(says.date, locale) });
      case "none":
        return t("noneFree");
    }
  };

  return (
    <>
      <ScreenHeader variant="tab" title={tShell("tabs.kos")} />
      <Section title={t("yourRoom")}>
        <Card>
          {yourRoom && yourType && (
            <ListRow
              title={t("room", { room: yourRoom.name })}
              secondary={[yourRoom.typeName, words.about(yourType)].filter(Boolean).join(", ")}
              href={roomPath(yourRoom.id)}
            />
          )}
          <ListRow
            title={kos.kosName}
            secondary={kos.address || undefined}
            action={
              kos.address ? (
                <IconLink
                  look="outline"
                  icon={MapPin}
                  label={t("openMaps")}
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${kos.kosName}, ${kos.address}`)}`}
                  target="_blank"
                  rel="noreferrer"
                />
              ) : undefined
            }
          />
        </Card>
      </Section>
      {kos.types.length > 0 && (
        <Section title={t("rooms")}>
          <Card>
            {kos.types.map((type) => (
              <ListRow key={type.id} title={t("typeRoom", { type: type.name })} secondary={line(type)} value={formatRupiah(type.price)} href={roomTypePath(type.id)} />
            ))}
          </Card>
        </Section>
      )}
    </>
  );
}
