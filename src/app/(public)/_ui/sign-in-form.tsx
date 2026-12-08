"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState, useRef, useState } from "react";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { requestPasswordReset, signInWithPassword } from "../auth-actions";
import { EMPTY_FORM, type FormState } from "../form-state";
import { useFocusFirstError } from "./use-focus-error";

const ORDER = ["email", "password"] as const satisfies Array<"email" | "password">;

/**
 * Email, password, "Forgot password?" under the password, then Sign in
 * straight after (spec section 10). Forgot password uses the email typed
 * above it; Enter in either field signs in. `next` is the role page to open
 * afterwards, if any.
 */
export function SignInForm({ initialEmail = "", next }: { initialEmail?: string; next?: string }) {
  const t = useTranslations("auth");
  const form = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [signInState, signIn, signingIn] = useActionState(signInWithPassword, EMPTY_FORM);
  const [forgotState, forgot, sendingReset] = useActionState(requestPasswordReset, EMPTY_FORM);
  const [last, setLast] = useState<"signIn" | "forgot">("signIn");
  const state: FormState = last === "forgot" ? forgotState : signInState;
  useFocusFirstError(form, state, ORDER);

  const error = (field: "email" | "password") => {
    const key = state.errors?.[field];
    return key ? t(`errors.${key}`) : undefined;
  };

  return (
    <form
      ref={form}
      noValidate
      action={(data) => {
        setLast("signIn");
        signIn(data);
      }}
      className="flex flex-col gap-7"
    >
      {next !== undefined && <input type="hidden" name="next" value={next} />}
      <div className="flex flex-col gap-6">
        <TextField
          name="email"
          type="email"
          label={t("fields.email")}
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="next"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={error("email")}
        />
        <div className="flex flex-col gap-2">
          <TextField
            name="password"
            type="password"
            label={t("fields.password")}
            autoComplete="current-password"
            enterKeyHint="go"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={error("password")}
          />
          <div className="flex justify-end">
            <Button
              variant="text"
              pending={sendingReset}
              onClick={() => {
                if (!form.current) return;
                const data = new FormData(form.current);
                setLast("forgot");
                startTransition(() => forgot(data));
              }}
            >
              {t("signIn.forgot")}
            </Button>
          </div>
        </div>
      </div>
      <Button type="submit" block pending={signingIn}>
        {t("signIn.button")}
      </Button>
    </form>
  );
}
