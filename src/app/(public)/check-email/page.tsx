import { Mail } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Note } from "@/components/note";
import { ScreenHeader } from "@/components/screen-header";
import { formatTime } from "@/i18n/format";
import { SIGN_IN_EMAIL_PATH, SIGN_UP_PATH } from "@/server/auth/paths";
import { isGmail, PENDING_COOKIE, readPending, resendWait } from "@/server/auth/pending-email";
import { DEMO_TIME_ZONE } from "@/server/demo/time-zone";
import { transportKind } from "@/server/email/transport";
import { AuthPage } from "../_ui/auth-parts";
import { ConfirmedWatcher, ResendSection } from "../_ui/check-email";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.checkEmail");
  return { title: t("title") };
}

export const dynamic = "force-dynamic";

/** Check your email (AuthCheckEmail board), after sign-up and after asking for a reset link. */
export default async function CheckEmailPage() {
  const pending = readPending((await cookies()).get(PENDING_COOKIE)?.value);
  if (!pending) redirect(SIGN_IN_EMAIL_PATH);
  const t = await getTranslations("auth.checkEmail");
  const tCommon = await getTranslations("common.button");
  const locale = await getLocale();
  const verify = pending.kind === "verify";
  const back = verify ? SIGN_UP_PATH : SIGN_IN_EMAIL_PATH;
  const sender = transportKind() === "smtp" ? process.env.GMAIL_USER : undefined;
  const gmail = isGmail(pending.email);

  return (
    <AuthPage className={gmail ? "pb-32" : undefined}>
      <ScreenHeader variant="sub" title={t("title")} backHref={back} backLabel={tCommon("back")} />
      <div className="flex flex-col gap-3">
        <Card>
          <ListRow
            icon={Mail}
            title={pending.email}
            secondary={t("sentAt", { time: formatTime(new Date(pending.sentAt), { locale, timeZone: DEMO_TIME_ZONE }) })}
          />
        </Card>
        <p className="px-1 text-secondary text-ink-muted">{t(verify ? "verifyText" : "resetText")}</p>
      </div>
      <ResendSection initialWaitMs={resendWait(pending)} differentHref={back} />
      <Note kind="info">{sender ? t("spamFrom", { address: sender }) : t("spam")}</Note>
      {gmail && (
        <div className="fixed inset-x-0 bottom-6 z-20 mx-auto flex w-full max-w-app px-4">
          <Button href="https://mail.google.com/mail/u/0/#inbox" target="_blank" rel="noopener" block className="shadow-float">
            {t("openGmail")}
          </Button>
        </div>
      )}
      {verify && <ConfirmedWatcher />}
    </AuthPage>
  );
}
