"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { RefusalData } from "@/i18n/refusal";
import { isInviteCode, normalizeInviteCode } from "@/lib/invite-code";
import { callAuth } from "@/server/auth/call-auth";
import { text } from "@/server/auth/form-input";
import { JOIN_PATH, joinPath, SIGN_IN_EMAIL_PATH, SIGN_UP_PATH } from "@/server/auth/paths";
import { requestIp } from "@/server/auth/request-ip";
import { JOIN_COOKIE, joinCookie } from "@/server/invites/join-cookie";
import { joinerOfRequest, type JoinView, joinView, refusedView } from "@/server/invites/join-view";
import { redeemInvite } from "@/server/invites/redeem";
import { refusalData } from "@/server/refusal-data";

/** Looks up a whole code as soon as it's typed, pasted or scanned. */
export async function lookUpCode(code: string): Promise<JoinView> {
  const h = await headers();
  return joinView(text(code), await joinerOfRequest(), requestIp(h));
}

/** A refusal about the phone or a failed save leaves the card up. Anything else takes its place. */
export type JoinFailure = { on: "code"; view: JoinView } | { on: "phone" | "form"; refusal: RefusalData };

/** Joins, then opens the role's home. */
export async function joinWithCode(typed: string, phone: string): Promise<JoinFailure> {
  const code = normalizeInviteCode(text(typed));
  const h = await headers();
  let home: string;
  try {
    ({ home } = await redeemInvite(h, { code, phone: text(phone), ip: requestIp(h) }));
  } catch (error) {
    const refusal = refusalData(error, "join");
    if (refusal.code === "invalid") return { on: "phone", refusal };
    if (refusal.code === "generic") return { on: "form", refusal };
    const joiner = await joinerOfRequest();
    // Signed out since the page opened: the page asks them to sign in, and keeps the code.
    if (!joiner) redirect(joinPath(code));
    return { on: "code", view: await refusedView(code, refusal, joiner.userId) };
  }
  (await cookies()).delete(JOIN_COOKIE);
  redirect(home);
}

/** "Create an account" and "Sign in" on the signed-out Join page: keeps the code, then goes there. */
export async function signInToJoin(form: FormData): Promise<never> {
  const code = normalizeInviteCode(text(form.get("code")));
  if (isInviteCode(code)) (await cookies()).set(joinCookie(code));
  redirect(form.get("to") === "sign-in" ? SIGN_IN_EMAIL_PATH : SIGN_UP_PATH);
}

/** A demo user opened a real code: ends the demo's session and comes back to the same code. */
export async function leaveDemoToJoin(form: FormData): Promise<never> {
  const code = normalizeInviteCode(text(form.get("code")));
  await callAuth("/sign-out", {});
  redirect(isInviteCode(code) ? joinPath(code) : JOIN_PATH);
}
