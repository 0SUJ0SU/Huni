import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { parseLocale } from "@/i18n/config";
import { formatDayWithYear } from "@/i18n/format";
import { requireRole } from "@/server/auth/require-role";
import { NotAllowed, NotFound } from "@/server/errors";
import { type KosDetail, kosDetail } from "@/server/kos/read";
import { saveKos } from "../actions";
import { ArchiveKos, RestoreKos } from "../archive-kos";
import { KosForm } from "../kos-form";
import { KOS_LIST_PATH } from "../paths";

/**
 * Kos detail (OwnerKosDetail): the form, Save, then Archive kos. An archived
 * kos can't be edited, so it shows Restore alone.
 */
export default async function KosDetailPage({ params }: { params: Promise<{ kosId: string }> }) {
  const actor = await requireRole("owner");
  const { kosId } = await params;
  let kos: KosDetail;
  try {
    kos = await kosDetail(actor, kosId);
  } catch (error) {
    if (error instanceof NotFound || error instanceof NotAllowed) notFound();
    throw error;
  }
  const [t, locale] = await Promise.all([getTranslations("common.button"), getLocale()]);
  return (
    // OwnerKosDetail spaces everything 24px apart, fields and header alike.
    <div className="flex flex-col gap-6">
      <ScreenHeader variant="sub" title={kos.name} backHref={KOS_LIST_PATH} backLabel={t("back")} />
      {kos.archivedOn ? (
        <RestoreKos kosId={kos.id} archivedOn={formatDayWithYear(kos.archivedOn, parseLocale(locale))} />
      ) : (
        <>
          <KosForm
            mode="edit"
            action={saveKos.bind(null, kos.id)}
            initial={{ name: kos.name, address: kos.address, timeZone: kos.timeZone, noticePeriodDays: kos.noticePeriodDays }}
          />
          <ArchiveKos kosId={kos.id} name={kos.name} people={kos.people} />
        </>
      )}
    </div>
  );
}
