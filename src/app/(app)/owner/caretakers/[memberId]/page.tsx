import { CalendarDays, Phone } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { buttonClass } from "@/components/button-class";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { parseLocale } from "@/i18n/config";
import { formatDayWithYear, formatPhone } from "@/i18n/format";
import { requireRole } from "@/server/auth/require-role";
import { type CaretakerDetail, caretakerDetail } from "@/server/caretakers/read";
import { NotAllowed, NotFound } from "@/server/errors";
import { CARETAKERS_PATH } from "../paths";
import { RemoveCaretaker } from "../remove-caretaker";
import { KosAssignments } from "../switch-rows";

/**
 * Caretaker detail (OwnerCaretakerDetail): phone with Call, since when, a
 * switch for each active kos, and Remove. The board's "Kos he looks after"
 * became "Looks after", so no pronoun is guessed from a name.
 */
export default async function CaretakerDetailPage({ params }: { params: Promise<{ memberId: string }> }) {
  const actor = await requireRole("owner");
  const { memberId } = await params;
  let caretaker: CaretakerDetail;
  try {
    caretaker = await caretakerDetail(actor, memberId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const [t, tCommon, locale] = await Promise.all([getTranslations("owner.caretakers"), getTranslations("common.button"), getLocale().then(parseLocale)]);
  const assigned = new Set(caretaker.kos.map((k) => k.id));
  return (
    <>
      <ScreenHeader variant="sub" title={caretaker.name} backHref={CARETAKERS_PATH} backLabel={tCommon("back")} />
      <Card>
        {caretaker.phone ? (
          <ListRow
            icon={Phone}
            title={formatPhone(caretaker.phone)}
            secondary={t("phone")}
            action={
              <a
                href={`tel:${caretaker.phone}`}
                aria-label={t("callName", { name: caretaker.name })}
                className={buttonClass({ variant: "white", edge: true, className: "h-9 min-w-0 flex-none px-4" })}
              >
                {t("call")}
              </a>
            }
          />
        ) : (
          <ListRow icon={Phone} title={t("noPhone")} />
        )}
        <ListRow icon={CalendarDays} title={t("since")} value={formatDayWithYear(caretaker.since, locale)} />
      </Card>
      {caretaker.allKos.length > 0 && (
        <Section title={t("looksAfter")}>
          <Card>
            <KosAssignments memberId={caretaker.memberId} kos={caretaker.allKos.map((k) => ({ ...k, on: assigned.has(k.id) }))} />
          </Card>
          <p className="px-1 text-secondary text-ink-muted">{t("onlySwitchedOn", { name: caretaker.name })}</p>
        </Section>
      )}
      <RemoveCaretaker memberId={caretaker.memberId} name={caretaker.name} />
    </>
  );
}
