import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { googleEnabled } from "@/server/auth/better-auth";
import { currentSession } from "@/server/auth/current-session";
import { SIGN_IN_EMAIL_PATH, SIGN_IN_PATH } from "@/server/auth/paths";
import { AuthPage, AuthSwitch, OrDivider } from "../_ui/auth-parts";
import { GoogleButton } from "../_ui/google-button";
import { SignUpForm } from "../_ui/sign-up-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.signUp");
  return { title: t("title") };
}

/** Create an account (AuthSignUp board). */
export default async function SignUpPage() {
  if (await currentSession()) redirect("/");
  const t = await getTranslations("auth");
  const tCommon = await getTranslations("common.button");
  return (
    <AuthPage>
      <ScreenHeader variant="sub" title={t("signUp.title")} backHref={SIGN_IN_PATH} backLabel={tCommon("back")} />
      <SignUpForm />
      {googleEnabled && (
        <>
          <OrDivider />
          <GoogleButton />
        </>
      )}
      <AuthSwitch prompt={t("signUp.haveAccount")} label={t("signUp.signIn")} href={SIGN_IN_EMAIL_PATH} />
    </AuthPage>
  );
}
