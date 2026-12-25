import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { formatTime } from "@/i18n/format";
import { currentSession } from "@/server/auth/current-session";
import { browserDemo } from "@/server/auth/landing";
import { cleanNextPath, withNext } from "@/server/auth/next-path";
import { DEMO_ENDED_PATH, PRIVACY_PATH, SIGN_IN_EMAIL_PATH, SIGN_UP_PATH } from "@/server/auth/paths";
import { DEMO_TIME_ZONE } from "@/server/demo/time-zone";
import { DemoRows } from "../_ui/demo-rows";
import { FreshDemo } from "../_ui/fresh-demo";
import { Hero } from "../_ui/hero";
import { Intro, INTRO_CSS, INTRO_SCRIPT } from "../_ui/intro";

export const metadata: Metadata = { title: "Huni" };

/**
 * Sign in (SignIn board), or "Continue your demo" when this browser has a demo
 * open (AuthDemoOpen board). Plays the intro on a cold start. Privacy
 * is at the foot. `?next=` is the
 * role page that sent a signed-out visitor here, and it goes on to the sign-in
 * form.
 */
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  if (await currentSession()) redirect(withNext("/", next));
  const demo = await browserDemo();
  if (demo.status === "ended") redirect(DEMO_ENDED_PATH);
  const t = await getTranslations();
  const open = demo.status === "open";

  return (
    <>
      <style>{INTRO_CSS}</style>
      <script dangerouslySetInnerHTML={{ __html: INTRO_SCRIPT }} />
      <Intro wordmark={t("common.brand.wordmark")} />
      <div className="flex min-h-dvh flex-col px-4 pt-14 pb-6">
        <Hero />
        <div className="mt-8">
          <DemoRows heading={open ? "continueTitle" : "tryTitle"} riseStep={1} next={cleanNextPath(next) ?? undefined} />
        </div>
        {open ? (
          <>
            <p data-intro-rise="2" className="mt-3 px-1 text-secondary text-ink-muted">
              {t("auth.demo.startedAt", {
                time: formatTime(demo.startedAt, { locale: await getLocale(), timeZone: DEMO_TIME_ZONE }),
              })}
            </p>
            <div className="mt-7">
              <FreshDemo riseStep={2} />
            </div>
          </>
        ) : (
          <p data-intro-rise="2" className="mt-3 px-1 text-secondary text-ink-muted">
            {t("auth.demo.note")}
          </p>
        )}
        <div data-intro-rise="3" className="mt-auto flex flex-col gap-2 pt-7">
          <Button href={withNext(SIGN_IN_EMAIL_PATH, next)} variant={open ? "white" : "main"} edge={open} block>
            {t("auth.signIn.button")}
          </Button>
          <Button href={SIGN_UP_PATH} variant="white" edge block>
            {t("auth.signIn.createAccount")}
          </Button>
          <Link href={PRIVACY_PATH} className="flex h-target items-center self-center px-3 text-secondary font-medium text-ink-muted">
            {t("auth.signIn.privacy")}
          </Link>
        </div>
      </div>
    </>
  );
}
