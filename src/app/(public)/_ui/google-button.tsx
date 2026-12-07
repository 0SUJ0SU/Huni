"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/button";
import { signInWithGoogle } from "../auth-actions";
import { EMPTY_FORM } from "../form-state";

/** "Continue with Google": a white pill. Its own form, so it never submits the email form. */
export function GoogleButton() {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState(signInWithGoogle, EMPTY_FORM);
  const error = state.errors?.form;
  return (
    <form action={action} className="flex flex-col gap-2">
      <Button type="submit" variant="white" edge block pending={pending}>
        {t("signIn.google")}
      </Button>
      {error && (
        <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
          {t(`errors.${error}`)}
        </p>
      )}
    </form>
  );
}
