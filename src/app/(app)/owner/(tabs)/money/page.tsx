import { Banknote } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/server/auth/require-role";
import { currentKosChoice } from "@/server/kos/selection";
import { KosSwitcher } from "../../../_shell/kos-switcher";
import { EmptyTab } from "../../../_shell/tab-page";

export default async function OwnerMoney() {
  const actor = await requireRole("owner");
  const choice = await currentKosChoice(actor);
  const t = await getTranslations("shell");
  return <EmptyTab title={t("tabs.money")} below={<KosSwitcher choice={choice} />} icon={Banknote} emptyTitle={t("empty.ownerMoney.title")} emptyText={t("empty.ownerMoney.text")} />;
}
