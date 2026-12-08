import { Megaphone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice } from "@/server/kos/selection";
import { KosSwitcher } from "../../../_shell/kos-switcher";
import { EmptyTab } from "../../../_shell/tab-page";

export default async function OwnerBoard() {
  const actor = await requireRole("owner");
  const choice = await currentKosChoice(actor);
  const t = await getTranslations("shell");
  return <EmptyTab title={t("tabs.board")} below={<KosSwitcher choice={choice} />} icon={Megaphone} emptyTitle={t("empty.ownerBoard.title")} emptyText={t("empty.ownerBoard.text")} />;
}
