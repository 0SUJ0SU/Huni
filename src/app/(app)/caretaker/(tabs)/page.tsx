import { Check } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice, singleKos } from "@/server/kos/selection";
import { CareNoKos } from "../../_shell/care-no-kos";
import { FALLBACK_TIME_ZONE } from "../../_shell/defaults";
import { HomeHeader } from "../../_shell/home-header";
import { KosSwitcher } from "../../_shell/kos-switcher";

/** Caretaker Today in Phase 0: the header with the assigned kos, then "All done for today". */
export default async function CaretakerToday() {
  const actor = await requireRole("caretaker");
  const [t, choice] = await Promise.all([getTranslations("shell.empty.careToday"), currentKosChoice(actor)]);
  const kos = singleKos(choice);
  return (
    <>
      <HomeHeader role="caretaker" timeZone={kos?.timeZone ?? FALLBACK_TIME_ZONE} below={<KosSwitcher choice={choice} />} />
      {kos ? <EmptyState icon={Check} title={t("title")} text={t("text")} /> : <CareNoKos ownerName={actor.ownerName} />}
    </>
  );
}
