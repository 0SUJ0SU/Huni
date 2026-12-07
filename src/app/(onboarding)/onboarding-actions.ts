"use server";

import * as Sentry from "@sentry/nextjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { KOS_TIME_ZONES, type KosTimeZone } from "@/i18n/format";
import type { Messages } from "@/i18n/messages";
import { callAuth } from "@/server/auth/call-auth";
import { ROLE_HOME, SIGN_IN_PATH } from "@/server/auth/paths";
import { lookupMember, switchOrg } from "@/server/auth/session";
import { landingPath } from "@/server/auth/landing";
import { text } from "@/server/auth/form-input";
import { createFirstKos, finishFirstKos, setUpStage } from "@/server/onboarding/first-kos";
import { KOS_ADDRESS_MAX, KOS_NAME_MAX } from "@/server/onboarding/limits";

export type SetUpErrorKey = keyof Messages["onboarding"]["setUp"]["errors"];

export type SetUpState = {
  errors?: Partial<Record<"name" | "address" | "timeZone" | "form", SetUpErrorKey>>;
  values?: { name: string; address: string; timeZone: string };
};

/** Signs out through Better Auth's endpoint. The browser's demo cookie stays, so sign-in can still offer "Continue your demo". */
export async function signOut(): Promise<never> {
  await callAuth("/sign-out", {});
  redirect(SIGN_IN_PATH);
}

/**
 * "Create kos" (spec section 10, Set up your kos). For someone with no
 * membership yet it creates the org and its first kos; for an owner whose org
 * has no kos it adds the kos to that org. Anyone else goes where they belong.
 * Then opens owner Home.
 */
export async function createKos(_: SetUpState, form: FormData): Promise<SetUpState> {
  const h = await headers();
  const lookup = await lookupMember(h);
  const setUp = setUpStage(lookup);
  if (!setUp) redirect(landingPath(lookup));

  const name = text(form.get("name")).trim();
  const address = text(form.get("address")).trim();
  const timeZone = text(form.get("timeZone"));
  const values = { name, address, timeZone };
  const errors: SetUpState["errors"] = {
    name: name === "" ? "nameRequired" : [...name].length > KOS_NAME_MAX ? "nameLong" : undefined,
    address: [...address].length > KOS_ADDRESS_MAX ? "addressLong" : undefined,
    timeZone: (KOS_TIME_ZONES as readonly string[]).includes(timeZone) ? undefined : "timeZone",
  };
  if (errors.name || errors.address || errors.timeZone) return { errors, values };

  try {
    const input = { name, address, timeZone: timeZone as KosTimeZone };
    if (setUp.stage === "new") await createFirstKos(h, input);
    else await finishFirstKos(setUp.actor, input);
  } catch (error) {
    Sentry.captureException(error, { tags: { area: "onboarding" } });
    return { errors: { form: "generic" }, values };
  }
  redirect(ROLE_HOME.owner);
}

/** A row on "Choose a place": makes that org active and opens the role's home; a stale row goes back to the landing. */
export async function choosePlace(form: FormData): Promise<never> {
  const result = await switchOrg(await headers(), text(form.get("orgId")));
  redirect(result.ok ? result.home : "/");
}
