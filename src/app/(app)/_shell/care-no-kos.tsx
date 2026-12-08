import { House } from "lucide-react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@/components/empty-state";

/**
 * A caretaker with no kos given yet sees this on every tab (StatesCaretaker
 * board, "Not added to a kos yet"), naming the owner: "Ibu Sari hasn't given
 * you a kos yet."
 */
export function CareNoKos({ ownerName }: { ownerName: string | null }) {
  const t = useTranslations("shell.empty.careNoKos");
  return <EmptyState icon={House} title={t("title")} text={ownerName ? t("text", { owner: ownerName }) : t("textNoName")} />;
}
