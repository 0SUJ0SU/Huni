import { House, Mail, QrCode } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { Section } from "@/components/section";
import { firstName } from "@/lib/first-name";
import { flags } from "@/lib/flags";
import { currentSession } from "@/server/auth/current-session";
import { landingPath } from "@/server/auth/landing";
import { JOIN_PATH, SET_UP_KOS_PATH } from "@/server/auth/paths";
import { lookupMember } from "@/server/auth/session";
import { SignOutCard } from "../_ui/sign-out-card";
import { SmallWordmark } from "../_ui/wordmark";

export const metadata: Metadata = { title: "Huni" };

/** "No kos yet" (OnbNoKos board): signed in with no membership. */
export default async function StartPage() {
  const lookup = await lookupMember(await headers());
  if (lookup.status !== "no-membership") redirect(landingPath(lookup));
  const session = await currentSession();
  if (!session) redirect("/");
  const t = await getTranslations("onboarding");
  const name = firstName(session.user.name);

  return (
    <div className="flex min-h-dvh flex-col gap-7 px-4 pt-14 pb-10">
      <SmallWordmark />
      <h1 className="px-1 font-display text-title break-words text-ink">
        {name ? t("start.welcome", { name }) : t("start.welcomeNoName")}
      </h1>
      <Section title={t("start.how")}>
        <Card>
          <ListRow href={SET_UP_KOS_PATH} icon={House} title={t("start.own")} secondary={t("start.ownDetail")} />
          {flags.join && <ListRow href={JOIN_PATH} icon={QrCode} title={t("start.code")} secondary={t("start.codeDetail")} />}
        </Card>
      </Section>
      <Section title={t("start.account")}>
        <SignOutCard>
          <ListRow icon={Mail} title={session.user.email} />
        </SignOutCard>
      </Section>
    </div>
  );
}
