import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenHeader } from "@/components/screen-header";
import { landingPath } from "@/server/auth/landing";
import { START_PATH } from "@/server/auth/paths";
import { lookupMember } from "@/server/auth/session";
import { setUpStage } from "@/server/onboarding/first-kos";
import { SetUpKosForm } from "./set-up-kos-form";

export const metadata: Metadata = { title: "Huni" };

/** "Set up your kos" (OnbSetUpKos board): the owner's org and first kos in one step, or the first kos of an org setup left without one. */
export default async function SetUpKosPage() {
  const lookup = await lookupMember(await headers());
  const setUp = setUpStage(lookup);
  if (!setUp) redirect(landingPath(lookup));
  const t = await getTranslations();
  // An owner finishing setup has nowhere to go back to: "No kos yet" would send them here.
  const back = setUp.stage === "new" ? { backHref: START_PATH, backLabel: t("common.button.back") } : {};

  return (
    <div className="flex min-h-dvh flex-col gap-7 px-4 pt-14 pb-10">
      <ScreenHeader variant="sub" title={t("onboarding.setUp.title")} {...back} />
      <SetUpKosForm />
    </div>
  );
}
