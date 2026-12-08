"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isEmailConfirmed, resetTokenEmail, userIdForEmail } from "@/server/auth/accounts";
import { callAuth } from "@/server/auth/call-auth";
import { currentSession } from "@/server/auth/current-session";
import { checkEmail, checkNewPassword, type FieldError, normalizeEmail, text } from "@/server/auth/form-input";
import { NEXT_PARAM, withNext } from "@/server/auth/next-path";
import { CHECK_EMAIL_PATH, NEW_PASSWORD_PATH, SIGN_IN_EMAIL_PATH } from "@/server/auth/paths";
import { type Pending, PENDING_COOKIE, pendingCookie, readPending, resendWait } from "@/server/auth/pending-email";
import type { AuthErrorKey, FormState } from "./form-state";

/**
 * The auth screens' server actions (spec section 10). Each one calls Better
 * Auth's own endpoint through callAuth(), so rate limits and the origin check
 * apply, then redirects or returns errors keyed to `auth.errors` messages.
 */

const fieldError: Record<FieldError, AuthErrorKey> = {
  required: "emailRequired",
  invalid: "emailInvalid",
  short: "passwordShort",
  long: "passwordLong",
};

function emailError(email: string): AuthErrorKey | undefined {
  const problem = checkEmail(email);
  return problem ? fieldError[problem] : undefined;
}

function newPasswordError(password: string): AuthErrorKey | undefined {
  const problem = checkNewPassword(password);
  if (!problem) return undefined;
  return problem === "required" ? "passwordRequired" : fieldError[problem];
}

function failure(status: number, code: string): AuthErrorKey {
  if (status === 429) return "tooMany";
  if (code === "INVALID_EMAIL_OR_PASSWORD" || code === "DEMO_SIGN_IN_ONLY") return "wrongPassword";
  if (code === "PASSWORD_TOO_SHORT") return "passwordShort";
  if (code === "PASSWORD_TOO_LONG") return "passwordLong";
  if (code === "INVALID_EMAIL") return "emailInvalid";
  return "generic";
}

async function startPending(pending: Pending): Promise<never> {
  (await cookies()).set(pendingCookie(pending));
  redirect(CHECK_EMAIL_PATH);
}

/** Sign in with email and password. An unconfirmed email gets a new link (Better Auth sends it) and "Check your email". */
export async function signInWithPassword(_: FormState, form: FormData): Promise<FormState> {
  const email = normalizeEmail(form.get("email"));
  const password = text(form.get("password"));
  const values = { email };
  const errors = { email: emailError(email), password: password ? undefined : ("passwordRequired" as const) };
  if (errors.email || errors.password) return { errors, values };

  const result = await callAuth("/sign-in/email", { email, password, callbackURL: "/" });
  // "/" checks `next` belongs to the role signed in as; anything else is dropped here.
  if (result.ok) redirect(withNext("/", form.get(NEXT_PARAM)));
  if (result.code === "EMAIL_NOT_VERIFIED") {
    const userId = (await userIdForEmail(email)) ?? undefined;
    return startPending({ kind: "verify", email, userId, sentAt: Date.now() });
  }
  const key = failure(result.status, result.code);
  return key === "emailInvalid" ? { errors: { email: key }, values } : { errors: { password: key }, values };
}

/** "Forgot password?": sends a reset link to the email typed above it. Better Auth answers the same whether or not the account exists. */
export async function requestPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const email = normalizeEmail(form.get("email"));
  const values = { email };
  if (!email) return { errors: { email: "forgotNeedsEmail" }, values };
  const problem = emailError(email);
  if (problem) return { errors: { email: problem }, values };

  const result = await callAuth("/request-password-reset", { email, redirectTo: NEW_PASSWORD_PATH });
  if (!result.ok) return { errors: { email: failure(result.status, result.code) }, values };
  return startPending({ kind: "reset", email, sentAt: Date.now() });
}

/** Create an account, then "Check your email". */
export async function signUpWithPassword(_: FormState, form: FormData): Promise<FormState> {
  const name = text(form.get("name")).trim();
  const email = normalizeEmail(form.get("email"));
  const password = text(form.get("password"));
  const values = { name, email };
  const errors = {
    name: name ? undefined : ("nameRequired" as const),
    email: emailError(email),
    password: newPasswordError(password),
  };
  if (errors.name || errors.email || errors.password) return { errors, values };

  const result = await callAuth<{ user: { id: string } }>("/sign-up/email", { name, email, password, callbackURL: "/" });
  if (!result.ok) {
    const key = failure(result.status, result.code);
    return key === "emailInvalid" ? { errors: { email: key }, values } : { errors: { form: key }, values };
  }
  return startPending({ kind: "verify", email, userId: result.data.user.id, sentAt: Date.now() });
}

/** Continue with Google: Better Auth returns Google's URL and sets its state cookie. Google comes back to `/`, with `next` if there was one. */
export async function signInWithGoogle(_: FormState, form: FormData): Promise<FormState> {
  const next = form.get(NEXT_PARAM);
  const result = await callAuth<{ url: string }>("/sign-in/social", {
    provider: "google",
    callbackURL: withNext("/", next),
    errorCallbackURL: withNext(`${SIGN_IN_EMAIL_PATH}?error=google`, next),
  });
  if (!result.ok || !result.data.url) return { errors: { form: failure(result.ok ? 500 : result.status, result.ok ? "" : result.code) } };
  redirect(result.data.url);
}

export type ResendResult = { ok: true; sentAt: number } | { ok: false; waitMs: number } | { ok: false; error: AuthErrorKey };

/** "Send it again": at most once a minute, checked here as well as on the page. */
export async function resendEmail(): Promise<ResendResult> {
  const jar = await cookies();
  const pending = readPending(jar.get(PENDING_COOKIE)?.value);
  if (!pending) redirect(SIGN_IN_EMAIL_PATH);
  const waitMs = resendWait(pending);
  if (waitMs > 0) return { ok: false, waitMs };

  const result =
    pending.kind === "verify"
      ? await callAuth("/send-verification-email", { email: pending.email, callbackURL: "/" })
      : await callAuth("/request-password-reset", { email: pending.email, redirectTo: NEW_PASSWORD_PATH });
  if (!result.ok) return { ok: false, error: failure(result.status, result.code) };
  const sentAt = Date.now();
  jar.set(pendingCookie({ ...pending, sentAt }));
  return { ok: true, sentAt };
}

export type ConfirmedCheck = { status: "waiting" } | { status: "confirmed"; next: string };

/**
 * Polled by "Check your email": has the account this browser just made
 * confirmed its email? Opened in this browser, the link also signed it in, so
 * it moves on to the app; opened elsewhere, it moves on to sign in.
 */
export async function checkConfirmed(): Promise<ConfirmedCheck> {
  const pending = readPending((await cookies()).get(PENDING_COOKIE)?.value);
  if (!pending || pending.kind !== "verify" || !pending.userId) return { status: "waiting" };
  if (!(await isEmailConfirmed(pending.userId))) return { status: "waiting" };
  const session = await currentSession();
  return { status: "confirmed", next: session ? "/" : `${SIGN_IN_EMAIL_PATH}?confirmed=1` };
}

/** Set a new password from the reset link, then sign in with it. */
export async function setNewPassword(_: FormState, form: FormData): Promise<FormState> {
  const token = text(form.get("token"));
  const password = text(form.get("password"));
  const problem = newPasswordError(password);
  if (problem) return { errors: { password: problem } };

  const email = await resetTokenEmail(token);
  if (!email) return { expired: true };
  const reset = await callAuth("/reset-password", { token, newPassword: password });
  if (!reset.ok) {
    if (reset.code === "INVALID_TOKEN") return { expired: true };
    return { errors: { password: failure(reset.status, reset.code) } };
  }
  (await cookies()).delete(PENDING_COOKIE);
  const signIn = await callAuth("/sign-in/email", { email, password, callbackURL: "/" });
  if (signIn.ok) redirect("/");
  redirect(SIGN_IN_EMAIL_PATH);
}
