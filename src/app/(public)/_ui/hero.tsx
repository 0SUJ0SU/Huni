import { useTranslations } from "next-intl";

/**
 * The lime card at the top of the sign-in pages: the wordmark in its corner
 * and the tagline as the page's h1 (SignIn, AuthDemoOpen and AuthDemoEnded boards).
 */
export function Hero() {
  const t = useTranslations();
  return (
    <div data-intro-card className="flex min-h-74 flex-col justify-between gap-8 rounded-2xl bg-lime px-5 pt-7 pb-6 text-lime-ink">
      <span data-intro-wordmark className="font-display text-wordmark whitespace-nowrap">
        {t("common.brand.wordmark")}
      </span>
      <h1 data-intro-rise="0" className="font-display text-tagline break-words">
        {t("auth.tagline")}
      </h1>
    </div>
  );
}
