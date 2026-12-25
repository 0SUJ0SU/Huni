import "server-only";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { listPlaces } from "@/server/onboarding/places";
import type { Actor } from "@/server/permissions/can";
import type { PlaceChoice } from "./account-parts";

/** Everywhere this person has access, for "Switch place" in Account and on the moved-out Home. */
export async function placeChoices(actor: Actor): Promise<PlaceChoice[]> {
  const [t, places] = await Promise.all([getTranslations(), listPlaces(await headers())]);
  return (places ?? []).map((p) => {
    const [first, ...rest] = p.kosNames;
    const title = !first ? p.orgName : rest.length ? t("onboarding.choosePlace.kosAndMore", { name: first, count: rest.length }) : first;
    const secondary = p.role === "tenant" && p.roomName ? t("onboarding.choosePlace.tenantRoom", { room: p.roomName }) : t(`shell.accountPage.roleLabel.${p.role}`);
    return { orgId: p.orgId, title, secondary, role: p.role, current: p.orgId === actor.orgId };
  });
}
