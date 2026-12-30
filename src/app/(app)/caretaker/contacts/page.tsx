import { Users } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import { parseLocale } from "@/i18n/config";
import { formatDayMonth, formatPhone } from "@/i18n/format";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { tenantContacts } from "@/server/tenants/contacts";
import { CareNoKos } from "../../_shell/care-no-kos";
import { KosSwitcher } from "../../_shell/kos-switcher";
import { ContactList } from "./contact-list";

/**
 * Tenant contacts (no board, after OwnerTenants), one kos at a time: everyone
 * living there or moving in, by room, with their phone and Call. No money and
 * no emergency contacts.
 */
export default async function TenantContactsPage() {
  const actor = await requireRole("caretaker");
  const [t, tCommon, locale, choice] = await Promise.all([
    getTranslations("caretaker.contacts"),
    getTranslations("common.button"),
    getLocale().then(parseLocale),
    currentKosChoice(actor),
  ]);
  const kos = singleKos(choice);
  const contacts = kos ? await tenantContacts(actor, kos.id) : [];
  const rows = contacts.map((c) => {
    const params = { room: c.roomName, phone: c.phone ? formatPhone(c.phone) : t("noPhone") };
    return {
      id: c.memberId,
      name: c.name,
      room: c.roomName,
      phone: c.phone,
      line: c.movesInOn ? t("lineMovingIn", { ...params, day: formatDayMonth(c.movesInOn, locale) }) : t("line", params),
    };
  });
  return (
    <>
      <ScreenHeader
        variant="sub"
        title={t("title")}
        backHref="/caretaker"
        backLabel={tCommon("back")}
        below={<KosSwitcher choice={choice} selected={kos?.id ?? null} />}
      />
      {!kos ? (
        <CareNoKos ownerName={actor.ownerName} />
      ) : rows.length > 0 ? (
        <ContactList key={kos.id} rows={rows} />
      ) : (
        <EmptyState icon={Users} title={t("empty.title")} text={t("empty.text")} />
      )}
    </>
  );
}
