import { Mail } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { resetTokenEmail } from "@/server/auth/accounts";
import { SIGN_IN_EMAIL_PATH } from "@/server/auth/paths";
import { AuthPage } from "../_ui/auth-parts";
import { ExpiredLink, NewPasswordForm } from "../_ui/new-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.newPassword");
  return { title: t("title") };
}

export const dynamic = "force-dynamic";

/**
 * Set a new password (AuthNewPassword board). Better Auth's reset link checks
 * the token and lands here with `?token=`, or with `?error=INVALID_TOKEN`.
 */
export default async function NewPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token = "" } = await searchParams;
  const t = await getTranslations("auth.newPassword");
  const email = token ? await resetTokenEmail(token) : null;

  return (
    <AuthPage>
      <ScreenHeader variant="sub" title={t("title")} backHref={SIGN_IN_EMAIL_PATH} backLabel={t("back")} />
      {email ? (
        <>
          <Card>
            <ListRow icon={Mail} title={email} />
          </Card>
          <NewPasswordForm token={token} />
        </>
      ) : (
        <ExpiredLink />
      )}
    </AuthPage>
  );
}
