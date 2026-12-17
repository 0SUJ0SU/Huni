import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Note } from "@/components/note";
import { ScreenHeader } from "@/components/screen-header";
import { googleEnabled } from "@/server/auth/better-auth";
import { currentSession } from "@/server/auth/current-session";
import { cleanNextPath, withNext } from "@/server/auth/next-path";
import { SIGN_IN_PATH, SIGN_UP_PATH } from "@/server/auth/paths";
import { PENDING_COOKIE, readPending } from "@/server/auth/pending-email";
import { AuthPage, AuthSwitch, OrDivider } from "../../_ui/auth-parts";
import { GoogleButton } from "../../_ui/google-button";
import { SignInForm } from "../../_ui/sign-in-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.signIn");
  return { title: t("title") };
}

/**
 * The sign-in form (AuthSignIn board). `?confirmed=1` comes after confirming
 * an email elsewhere, and `?error=google` when Google didn't finish. `?next=`
 * is the role page to open after signing in, carried by the form, Google and
 * the back button.
 */
export default async function SignInEmailPage({ searchParams }: { searchParams: Promise<{ confirmed?: string; error?: string; next?: string | string[] }> }) {
  const params = await searchParams;
  const next = cleanNextPath(params.next) ?? undefined;
  if (await currentSession()) redirect(withNext("/", next));
  const t = await getTranslations("auth");
  const tCommon = await getTranslations("common.button");
  const confirmed = params.confirmed === "1";
  const pending = confirmed ? readPending((await cookies()).get(PENDING_COOKIE)?.value) : null;

  return (
    <AuthPage>
      <ScreenHeader variant="sub" title={t("signIn.title")} backHref={withNext(SIGN_IN_PATH, next)} backLabel={tCommon("back")} />
      {confirmed && <Note kind="info">{t("signIn.confirmed")}</Note>}
      {params.error === "google" && (
        <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
          {t("errors.google")}
        </p>
      )}
      <SignInForm initialEmail={pending?.email} next={next} />
      {googleEnabled && (
        <>
          <OrDivider />
          <GoogleButton next={next} />
        </>
      )}
      <AuthSwitch prompt={t("signIn.newHere")} label={t("signIn.createAccount")} href={SIGN_UP_PATH} />
    </AuthPage>
  );
}
