"use client";

import { Key } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState, useRef, useState } from "react";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { TextField } from "@/components/text-field";
import { MIN_PASSWORD } from "@/server/auth/form-input";
import { SIGN_IN_EMAIL_PATH } from "@/server/auth/paths";
import { setNewPassword } from "../auth-actions";
import { EMPTY_FORM } from "../form-state";
import { PasswordRule } from "./auth-parts";
import { useFocusFirstError } from "./use-focus-error";

const ORDER = ["password"] as const satisfies Array<"password">;

/** The new password, its live check, then "Save and sign in" (AuthNewPassword board). */
export function NewPasswordForm({ token }: { token: string }) {
  const t = useTranslations("auth");
  const form = useRef<HTMLFormElement>(null);
  const [password, setPassword] = useState("");
  const [state, action, pending] = useActionState(setNewPassword, EMPTY_FORM);
  useFocusFirstError(form, state, ORDER);

  if (state.expired) return <ExpiredLink />;
  const key = state.errors?.password;

  return (
    <form ref={form} noValidate action={action} className="flex flex-col gap-7">
      <input type="hidden" name="token" value={token} />
      <TextField
        name="password"
        type="password"
        label={t("fields.newPassword")}
        autoComplete="new-password"
        enterKeyHint="go"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        extra={<PasswordRule met={password.length >= MIN_PASSWORD} />}
        error={key ? t(`errors.${key}`) : undefined}
      />
      <div className="flex flex-col gap-3">
        <Button type="submit" block pending={pending}>
          {t("newPassword.button")}
        </Button>
        <p className="px-1 text-secondary text-ink-muted">{t("newPassword.signedOutElsewhere")}</p>
      </div>
    </form>
  );
}

/** The link is unknown, used or past its hour (StatesErrors' expired state). */
export function ExpiredLink() {
  const t = useTranslations("auth.newPassword");
  return (
    <EmptyState
      icon={Key}
      title={t("expiredTitle")}
      text={t("expiredText")}
      action={
        <Button href={SIGN_IN_EMAIL_PATH} variant="white" edge>
          {t("expiredAction")}
        </Button>
      }
    />
  );
}
