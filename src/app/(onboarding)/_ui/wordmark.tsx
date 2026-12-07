import { useTranslations } from "next-intl";

/** The small wordmark above an onboarding title (OnbNoKos, OnbChoosePlace boards). */
export function SmallWordmark() {
  const t = useTranslations("common.brand");
  return <span className="px-1 font-display text-wordmark-sm text-ink">{t("wordmark")}</span>;
}
