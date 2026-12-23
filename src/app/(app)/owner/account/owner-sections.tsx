import { Archive, House, Plus } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ROLE_ICONS } from "@/components/role-icons";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatList } from "@/i18n/format";
import type { Actor } from "@/server/permissions/can";
import { caretakersOf } from "@/server/caretakers/read";
import { kosList } from "@/server/kos/read";
import { CARETAKERS_PATH } from "../caretakers/paths";
import { ADD_KOS_PATH, ARCHIVED_KOS_PATH, kosPath } from "../kos/paths";

/**
 * OwnerSettings' Your kos and People cards. Your kos lists each active kos,
 * then Add a kos, then "Archived kos" with the count when there are any
 * (decided by Jonathan, 22 December). The rows for later phases aren't shown.
 */
export async function OwnerAccountSections({ actor }: { actor: Actor }) {
  const [t, tKos, locale, list, { caretakers }] = await Promise.all([
    getTranslations("shell.accountPage"),
    getTranslations("owner.kos"),
    getLocale().then(parseLocale),
    kosList(actor),
    caretakersOf(actor),
  ]);
  return (
    <>
      <Section title={t("yourKos")}>
        <Card>
          {list.active.map((kos) => (
            <ListRow
              key={kos.id}
              icon={House}
              title={kos.name}
              secondary={kos.area ? tKos("roomsIn", { count: kos.rooms, area: kos.area }) : tKos("rooms", { count: kos.rooms })}
              href={kosPath(kos.id)}
            />
          ))}
          <ListRow icon={Plus} title={tKos("add")} href={ADD_KOS_PATH} />
          {list.archived.length > 0 && <ListRow icon={Archive} title={t("archivedKos")} value={list.archived.length} href={ARCHIVED_KOS_PATH} />}
        </Card>
      </Section>
      <Section title={t("people")}>
        <Card>
          <ListRow
            icon={ROLE_ICONS.caretaker}
            title={t("caretakers")}
            secondary={caretakers.length ? formatList(caretakers.map((c) => c.name), locale) : t("noCaretakers")}
            href={CARETAKERS_PATH}
          />
        </Card>
      </Section>
    </>
  );
}
