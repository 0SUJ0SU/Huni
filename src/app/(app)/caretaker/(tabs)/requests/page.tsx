import { Wrench } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice } from "@/server/kos/selection";
import { CareNoKos } from "../../../_shell/care-no-kos";


export default async function CaretakerRequests() {
  const actor = await requireRole("caretaker");
  const [t, choice] = await Promise.all([getTranslations("shell"), currentKosChoice(actor)]);
  return (
    <>
      <ScreenHeader variant="tab" title={t("tabs.requests")} />
      {choice.selected ? <EmptyState icon={Wrench} title={t("empty.careRequests.title")} text={t("empty.careRequests.text")} /> : <CareNoKos ownerName={actor.ownerName} />}
    </>
  );
}
