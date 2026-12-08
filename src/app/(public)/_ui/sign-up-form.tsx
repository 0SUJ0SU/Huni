"use client";

import { useTranslations } from "next-intl";
import { useActionState, useRef, useState } from "react";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { MIN_PASSWORD } from "@/server/auth/form-input";
import { signUpWithPassword } from "../auth-actions";
import { EMPTY_FORM } from "../form-state";
import { PasswordRule } from "./auth-parts";
import { useFocusFirstError } from "./use-focus-error";

const ORDER = ["name", "email", "password"] as const satisfies Array<"name" | "email" | "password">;

/** Name, email, password with the live length check, then Create an account (AuthSignUp board). */
export function SignUpForm() {
  const t = useTranslations("auth");
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [state, action, pending] = useActionState(signUpWithPassword, EMPTY_FORM);
  useFocusFirstError(form, state, ORDER);

  const error = (field: "name" | "email" | "password") => {
    const key = state.errors?.[field];
    return key ? t(`errors.${key}`) : undefined;
  };
  const formError = state.errors?.form;

  return (
    <form ref={form} noValidate action={action} className="flex flex-col gap-7">
      <div className="flex flex-col gap-6">
        <TextField
          name="name"
          label={t("fields.name")}
          autoComplete="name"
          autoCapitalize="words"
          enterKeyHint="next"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={error("name")}
        />
        <TextField
          name="email"
          type="email"
          label={t("fields.email")}
          hint={t("fields.emailHint")}
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="next"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={error("email")}
        />
        <TextField
          name="password"
          type="password"
          label={t("fields.password")}
          autoComplete="new-password"
          enterKeyHint="go"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          extra={<PasswordRule met={password.length >= MIN_PASSWORD} />}
          error={error("password")}
        />
      </div>
      {formError && (
        <p role="alert" className="-mb-4 px-1 text-secondary font-medium text-danger-text">
          {t(`errors.${formError}`)}
        </p>
      )}
      <Button type="submit" block pending={pending}>
        {t("signUp.button")}
      </Button>
    </form>
  );
}
