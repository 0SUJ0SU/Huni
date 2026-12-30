"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { callAuth } from "@/server/auth/call-auth";
import { NAME_MAX, text } from "@/server/auth/form-input";
import { ROLE_HOME } from "@/server/auth/paths";
import { requireMember } from "@/server/auth/session";
import { KOS_COOKIE, kosCookieValue, kosOptions, resolveKosChoice } from "@/server/kos/selection";
import { markUpdatesRead } from "@/server/notifications/read";
import { parseTheme, THEME_COOKIE, type ThemePreference } from "@/theme/theme";

const YEAR = 60 * 60 * 24 * 365;
const cookieBase = { path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production", maxAge: YEAR } as const;

/** A kos switcher chip. The choice is checked like a stored one, so a forged id falls back instead of sticking. */
export async function selectKos(form: FormData): Promise<void> {
  const actor = await requireMember();
  const wanted = text(form.get("kos"));
  const choice = resolveKosChoice(actor, await kosOptions(actor), wanted);
  if (choice.selected) (await cookies()).set(KOS_COOKIE, kosCookieValue(actor, choice.selected), cookieBase);
}

/**
 * Opening Updates marks the ones shown as read. Called from the page once it's
 * on screen, since rendering can also be a link's prefetch. Every page reloads
 * after, so the count on Home is right on the phone's back gesture too.
 */
export async function readUpdates(ids: string[]): Promise<void> {
  const actor = await requireMember();
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return;
  await markUpdatesRead(actor, ids);
  revalidatePath(ROLE_HOME[actor.role], "layout");
}

export type NameState = { error?: "nameRequired" | "nameLong" | "saveFailed"; saved?: number };

/** Account: change your name, through Better Auth's /update-user. */
export async function saveName(_: NameState, form: FormData): Promise<NameState> {
  await requireMember();
  const name = text(form.get("name")).trim();
  if (!name) return { error: "nameRequired" };
  if ([...name].length > NAME_MAX) return { error: "nameLong" };
  const result = await callAuth("/update-user", { name });
  if (!result.ok) return { error: "saveFailed" };
  revalidatePath("/", "layout");
  return { saved: Date.now() };
}

/** Account: the theme, saved on the user and in the cookie, so it outlasts sign-out. */
export async function saveTheme(preference: ThemePreference): Promise<{ ok: boolean }> {
  await requireMember();
  const theme = parseTheme(preference);
  const result = await callAuth("/update-user", { theme });
  if (result.ok) (await cookies()).set(THEME_COOKIE, theme, { ...cookieBase, httpOnly: false });
  return { ok: result.ok };
}
