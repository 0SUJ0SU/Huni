import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { addKos } from "../actions";
import { KosForm } from "../kos-form";
import { KOS_LIST_PATH } from "../paths";

/** Add a kos (OwnerAddKos): the setup form plus the notice period, 30 days to start. */
export default async function AddKosPage() {
  await requireRole("owner");
  const [t, tCommon] = await Promise.all([getTranslations("owner.kos"), getTranslations("common.button")]);
  return (
    // OwnerAddKos spaces everything 24px apart, fields and header alike.
    <div className="flex flex-col gap-6">
      <ScreenHeader variant="sub" title={t("addTitle")} backHref={KOS_LIST_PATH} backLabel={tCommon("back")} />
      <KosForm mode="add" action={addKos} initial={{ name: "", address: "", timeZone: "Asia/Jakarta", noticePeriodDays: 30 }} />
    </div>
  );
}
