import { Archive, House, Plus } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDayWithYear } from "@/i18n/format";
import { requireRole } from "@/server/auth/require-role";
import { kosList } from "@/server/kos/read";
import { ADD_KOS_PATH, ARCHIVED_KOS_ID, kosPath } from "./paths";

/** Your kos (OwnerKosList): each kos with its rooms and area, Add a kos, and archived kos at the foot when there are any. */
export default async function YourKosPage() {
  const actor = await requireRole("owner");
  const [t, tCommon, locale, list] = await Promise.all([getTranslations("owner.kos"), getTranslations("common.button"), getLocale(), kosList(actor)]);
  return (
    <>
      <ScreenHeader variant="sub" title={t("title")} backHref="/owner/account" backLabel={tCommon("back")} />
      <Card>
        {list.active.map((kos) => (
          <ListRow
            key={kos.id}
            icon={House}
            title={kos.name}
            secondary={kos.area ? t("roomsIn", { count: kos.rooms, area: kos.area }) : t("rooms", { count: kos.rooms })}
            href={kosPath(kos.id)}
          />
        ))}
        <ListRow icon={Plus} title={t("add")} href={ADD_KOS_PATH} />
      </Card>
      {list.archived.length > 0 && (
        <Section id={ARCHIVED_KOS_ID} title={t("archived")}>
          <Card>
            {list.archived.map((kos) => (
              <ListRow
                key={kos.id}
                icon={Archive}
                title={kos.name}
                secondary={t("archivedOn", { date: formatDayWithYear(kos.archivedOn, parseLocale(locale)) })}
                href={kosPath(kos.id)}
              />
            ))}
          </Card>
        </Section>
      )}
    </>
  );
}
