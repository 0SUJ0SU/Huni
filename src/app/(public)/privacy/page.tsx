import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { parseLocale } from "@/i18n/config";
import { formatDayFull } from "@/i18n/format";
import { SmallWordmark } from "../../(onboarding)/_ui/wordmark";

/** Change this with the words below it. */
const UPDATED_ON = "2026-12-25";
const CONTACT_EMAIL = "hunikos.app@gmail.com";

const SECTIONS = ["keeps", "google", "why", "who", "services", "demo", "leaving"] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("privacy");
  return { title: t("title") };
}

/** Privacy (Privacy board). Open to everyone, and the page Google's consent screen links to. */
export default async function PrivacyPage() {
  const [t, locale] = await Promise.all([getTranslations("privacy"), getLocale().then(parseLocale)]);
  return (
    <div className="flex min-h-dvh flex-col gap-6 px-5 pt-14 pb-10">
      <div className="-mx-1">
        <SmallWordmark />
      </div>
      <h1 className="font-display text-title break-words text-ink">{t("title")}</h1>
      <p className="text-secondary text-ink-muted">{t("updated", { day: formatDayFull(UPDATED_ON, locale) })}</p>
      {SECTIONS.map((section) => (
        <section key={section} className="flex flex-col gap-3">
          <h2 className="text-section text-ink">{t(`${section}.title`)}</h2>
          <p className="leading-6 text-ink">{t(`${section}.text`)}</p>
        </section>
      ))}
      <section className="flex flex-col gap-3">
        <h2 className="text-section text-ink">{t("questions.title")}</h2>
        <p className="leading-6 break-words text-ink">
          {t.rich("questions.text", {
            email: () => (
              <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium underline underline-offset-2">
                {CONTACT_EMAIL}
              </a>
            ),
          })}
        </p>
      </section>
    </div>
  );
}
