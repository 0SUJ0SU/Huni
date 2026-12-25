import { House, Key, User, Wrench } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDayLongMonth, formatRupiah } from "@/i18n/format";
import type { JoinCard } from "@/server/invites/join-view";

/** "You're joining": the kos, then the room with its price and start date, or Caretaker, then the owner. */
export function JoinCardSection({ card }: { card: JoinCard }) {
  const t = useTranslations("join");
  const locale = parseLocale(useLocale());
  return (
    <Section title={t("joining")}>
      <Card>
        <ListRow icon={House} title={card.kosName} secondary={card.kosAddress || undefined} />
        {card.kind === "caretaker" ? (
          <ListRow icon={Wrench} title={t("caretaker")} secondary={card.kosName} />
        ) : (
          card.roomName !== null && (
            <ListRow
              icon={Key}
              title={t("room", { room: card.roomName })}
              secondary={card.roomTypeName && card.moveInOn ? t("roomDetail", { type: card.roomTypeName, day: formatDayLongMonth(card.moveInOn, locale) }) : undefined}
              amount={card.price === null ? undefined : formatRupiah(card.price)}
            />
          )
        )}
        {card.ownerName !== null && <ListRow icon={User} title={t("owner")} secondary={card.ownerName} />}
      </Card>
    </Section>
  );
}
