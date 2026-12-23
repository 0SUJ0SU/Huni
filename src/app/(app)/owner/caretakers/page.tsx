import { Plus, Ticket } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { Initial } from "@/components/initial";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDay, formatList } from "@/i18n/format";
import { requireRole } from "@/server/auth/require-role";
import { caretakersOf } from "@/server/caretakers/read";
import { invitePath } from "../invites/paths";
import { caretakerPath, INVITE_CARETAKER_PATH } from "./paths";
import { KosToggles } from "./switch-rows";

/**
 * Caretakers (OwnerCaretakers): each caretaker with the kos they look after,
 * open caretaker codes, Invite a caretaker, then the three toggles for each
 * active kos and what caretakers always see.
 */
export default async function CaretakersPage() {
  const actor = await requireRole("owner");
  const [t, tCommon, locale, { caretakers, kos, openCodes }] = await Promise.all([
    getTranslations("owner.caretakers"),
    getTranslations("common.button"),
    getLocale().then(parseLocale),
    caretakersOf(actor),
  ]);
  return (
    <>
      <ScreenHeader variant="sub" title={t("title")} backHref="/owner/account" backLabel={tCommon("back")} />
      <Card>
        {caretakers.map((c) => (
          <ListRow
            key={c.memberId}
            leading={<Initial name={c.name} />}
            title={c.name}
            secondary={c.kos.length ? formatList(c.kos.map((k) => k.name), locale) : t("noKos")}
            href={caretakerPath(c.memberId)}
          />
        ))}
        {openCodes.map((code) => (
          <ListRow
            key={code.id}
            icon={Ticket}
            title={t("openCode", { kos: code.kosName })}
            secondary={t("openCodeLine", { day: formatDay(code.expiresOn, locale) })}
            href={invitePath(code.id)}
          />
        ))}
        <ListRow icon={Plus} title={t("invite")} href={INVITE_CARETAKER_PATH} />
      </Card>
      {kos.map((k) => (
        <Section key={k.id} title={t("togglesAt", { kos: k.name })}>
          <Card>
            <KosToggles kosId={k.id} values={{ canPost: k.canPost, canBroadcast: k.canBroadcast, canRecordCash: k.canRecordCash }} />
          </Card>
        </Section>
      ))}
      {kos.length > 0 && <p className="-mt-3 px-1 text-secondary text-ink-muted">{t("alwaysSee")}</p>}
    </>
  );
}
