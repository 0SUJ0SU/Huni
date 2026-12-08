import { Inbox } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { AvatarLink, IconLink } from "@/components/icon-button";
import { ScreenHeader } from "@/components/screen-header";
import { formatGreetingDate, type KosTimeZone } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import { currentSession } from "@/server/auth/current-session";
import { ROLE_HOME } from "@/server/auth/paths";
import type { Role } from "@/server/auth/roles";

/** The account button and the Inbox button, shared by every role's home header. */
export async function HeaderActions({ role }: { role: Role }) {
  const t = await getTranslations("shell");
  const session = await currentSession();
  const initial = firstName(session?.user.name).charAt(0).toLocaleUpperCase() || "?";
  const home = ROLE_HOME[role];
  return (
    <>
      <IconLink href={`${home}/inbox`} label={t("inbox")} icon={Inbox} />
      <AvatarLink href={`${home}/account`} label={t("account")} initial={initial} />
    </>
  );
}

/**
 * Home and Today headers (Main, OwnerHome, CareToday boards): today's date in
 * the kos's time zone, "Hi, {first name}", Inbox and the avatar; the kos
 * switcher sits below.
 */
export async function HomeHeader({ role, timeZone, below }: { role: Role; timeZone: KosTimeZone; below?: ReactNode }) {
  const [t, locale, session] = await Promise.all([getTranslations("shell"), getLocale(), currentSession()]);
  const name = firstName(session?.user.name);
  return (
    <ScreenHeader
      variant="home"
      date={formatGreetingDate(new Date(), { locale, timeZone })}
      title={name ? t("greeting", { name }) : t("greetingNoName")}
      actions={<HeaderActions role={role} />}
      below={below}
    />
  );
}
