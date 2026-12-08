import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ROLE_ICONS } from "@/components/role-icons";
import { Section } from "@/components/section";
import { SIGN_IN_PATH, START_PATH } from "@/server/auth/paths";
import { listPlaces, type Place } from "@/server/onboarding/places";
import { choosePlace } from "../onboarding-actions";
import { SignOutCard } from "../_ui/sign-out-card";
import { SmallWordmark } from "../_ui/wordmark";

export const metadata: Metadata = { title: "Huni" };

/** "Choose a place" (OnbChoosePlace board): one row per membership, last used first. */
export default async function ChoosePlacePage() {
  const places = await listPlaces(await headers());
  if (!places) redirect(SIGN_IN_PATH);
  if (places.length === 0) redirect(START_PATH);
  const t = await getTranslations("onboarding.choosePlace");

  const title = (place: Place) => {
    const [first, ...rest] = place.kosNames;
    if (!first) return place.orgName;
    return rest.length ? t("kosAndMore", { name: first, count: rest.length }) : first;
  };
  const secondary = (place: Place) => (place.role === "tenant" && place.roomName ? t("tenantRoom", { room: place.roomName }) : t(place.role));

  return (
    <div className="flex min-h-dvh flex-col gap-7 px-4 pt-14 pb-10">
      <SmallWordmark />
      <h1 className="px-1 font-display text-title break-words text-ink">{t("title")}</h1>
      <Section title={t("heading")}>
        <form action={choosePlace}>
          <Card>
            {places.map((place) => (
              <ListRow
                key={place.orgId}
                icon={ROLE_ICONS[place.role]}
                title={title(place)}
                secondary={secondary(place)}
                chevron
                button={{ type: "submit", name: "orgId", value: place.orgId }}
              />
            ))}
          </Card>
        </form>
        <p className="px-1 text-secondary text-ink-muted">{t("hint")}</p>
      </Section>
      <SignOutCard />
    </div>
  );
}
