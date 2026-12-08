import { Megaphone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice } from "@/server/kos/selection";
import { CareNoKos } from "../../../_shell/care-no-kos";
import { KosSwitcher } from "../../../_shell/kos-switcher";

export default async function CaretakerBoard() {
  const actor = await requireRole("caretaker");
  const [t, choice] = await Promise.all([getTranslations("shell"), currentKosChoice(actor)]);
  return (
    <>
      <ScreenHeader variant="tab" title={t("tabs.board")} below={<KosSwitcher choice={choice} />} />
      {choice.selected ? <EmptyState icon={Megaphone} title={t("empty.careBoard.title")} text={t("empty.careBoard.text")} /> : <CareNoKos ownerName={actor.ownerName} />}
    </>
  );
}
