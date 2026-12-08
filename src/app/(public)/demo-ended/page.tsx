import { Hourglass } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Note } from "@/components/note";
import { SIGN_IN_EMAIL_PATH, SIGN_UP_PATH } from "@/server/auth/paths";
import { DemoRows } from "../_ui/demo-rows";
import { Hero } from "../_ui/hero";

export const metadata: Metadata = { title: "Huni" };

/** Demo ended (AuthDemoEnded board): the note first, announced, then "Try the demo". The page scrolls. */
export default async function DemoEndedPage() {
  const t = await getTranslations("auth");
  return (
    <div className="flex min-h-dvh flex-col px-4 pt-14 pb-7">
      <Hero />
      <div role="status" className="mt-8">
        <Note kind="info" icon={Hourglass}>
          {t("demo.ended")}
        </Note>
      </div>
      <div className="mt-7">
        <DemoRows heading="tryTitle" />
      </div>
      <p className="mt-3 px-1 text-secondary text-ink-muted">{t("demo.note")}</p>
      <div className="mt-7 flex flex-col gap-2">
        <Button href={SIGN_IN_EMAIL_PATH} block>
          {t("signIn.button")}
        </Button>
        <Button href={SIGN_UP_PATH} variant="white" edge block>
          {t("signIn.createAccount")}
        </Button>
      </div>
    </div>
  );
}
