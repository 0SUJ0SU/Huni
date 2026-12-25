import { Mail, QrCode } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/button";
import { Card } from "@/components/card";
import { ListRow } from "@/components/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { Section } from "@/components/section";
import { currentSession } from "@/server/auth/current-session";
import { flags } from "@/lib/flags";
import { JOIN_PATH, PRIVACY_PATH, ROLE_HOME } from "@/server/auth/paths";
import { ROLES, type Role } from "@/server/auth/roles";
import type { Actor } from "@/server/permissions/can";
import { listPlaces } from "@/server/onboarding/places";
import { parseTheme } from "@/theme/theme";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { FreshDemo } from "../../(public)/_ui/fresh-demo";
import { signOut } from "../../session-actions";
import { NameRow, type PlaceChoice, SeeDemoAs, SwitchPlace, ThemeSetting } from "./account-parts";
import { firstName } from "@/lib/first-name";

/**
 * Account (Me and OwnerSettings boards), for every role, from the avatar:
 * who you are, your name (editable) and email, the theme, "Switch place" with
 * more than one membership, "Join with a code" for another kos, Privacy, and Sign out. Demo users see "See this demo as"
 * and "Start a fresh demo" instead of the email.
 * `roleSections` sit under who you are: the owner's Your kos and People.
 */
export async function AccountView({ actor, roleSections }: { actor: Actor; roleSections?: ReactNode }) {
  const [t, session, places] = await Promise.all([getTranslations(), currentSession(), listPlaces(await headers())]);
  if (!session) return null;
  const { user } = session;
  const role: Role = actor.role;
  const initial = firstName(user.name).charAt(0).toLocaleUpperCase() || "?";
  const roleLabel = (r: Role) => t(`shell.accountPage.roleLabel.${r}`);

  const choices: PlaceChoice[] = (places ?? []).map((p) => {
    const [first, ...rest] = p.kosNames;
    const title = !first ? p.orgName : rest.length ? t("onboarding.choosePlace.kosAndMore", { name: first, count: rest.length }) : first;
    const secondary = p.role === "tenant" && p.roomName ? t("onboarding.choosePlace.tenantRoom", { room: p.roomName }) : roleLabel(p.role);
    return { orgId: p.orgId, title, secondary, role: p.role, current: p.orgId === actor.orgId };
  });

  return (
    <>
      <ScreenHeader variant="sub" title={t("shell.accountPage.title")} backHref={ROLE_HOME[role]} backLabel={t("common.button.back")} />
      <Card className="flex items-center gap-4 px-5 py-4">
        <span aria-hidden="true" className="flex size-target flex-none items-center justify-center rounded-full bg-hero font-display text-section font-bold text-lime">
          {initial}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="line-clamp-2 font-medium break-words text-ink">{user.name}</span>
          <span className="text-secondary text-ink-muted">{roleLabel(role)}</span>
        </span>
      </Card>

      {roleSections}

      <Section title={t("shell.accountPage.profile")}>
        <Card>
          <NameRow name={user.name} />
          {!actor.isDemo && <ListRow icon={Mail} title={t("shell.accountPage.email")} secondary={user.email} />}
        </Card>
      </Section>

      <Section title={t("shell.accountPage.settings")}>
        <Card>
          <ThemeSetting initial={parseTheme((user as { theme?: unknown }).theme)} />
          <ListRow href={PRIVACY_PATH} title={t("shell.accountPage.privacy")} />
        </Card>
      </Section>

      {choices.length > 1 && (
        <Section title={t("shell.accountPage.place")}>
          <Card>
            <SwitchPlace places={choices} detail={t("shell.accountPage.switchPlaceDetail", { count: choices.length })} />
          </Card>
        </Section>
      )}

      {/* A demo user can't join, so there's no row to lead them to a refusal. */}
      {flags.join && !actor.isDemo && (
        <Card>
          <ListRow href={JOIN_PATH} icon={QrCode} title={t("shell.accountPage.joinCode")} secondary={t("shell.accountPage.joinCodeDetail")} />
        </Card>
      )}

      {actor.isDemo && (
        <>
          <Section title={t("shell.accountPage.seeAs")}>
            <SeeDemoAs roles={ROLES.filter((r) => r !== role)} labels={{ owner: roleLabel("owner"), caretaker: roleLabel("caretaker"), tenant: roleLabel("tenant") }} />
          </Section>
          <FreshDemo title={t("shell.accountPage.fresh")} detail={t("shell.accountPage.freshDetail")} />
        </>
      )}

      <form action={signOut}>
        <Button type="submit" variant="white" edge block>
          <span className="text-danger-text">{t("shell.accountPage.signOut")}</span>
        </Button>
      </form>
    </>
  );
}
