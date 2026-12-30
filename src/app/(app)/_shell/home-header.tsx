import { Inbox } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { AvatarLink, IconLink } from "@/components/icon-button";
import { ScreenHeader } from "@/components/screen-header";
import { formatGreetingDate, type KosTimeZone } from "@/i18n/format";
import { firstName } from "@/lib/first-name";
import { currentSession } from "@/server/auth/current-session";
import { ROLE_HOME } from "@/server/auth/paths";
import { requireRole } from "@/server/auth/require-role";
import type { Role } from "@/server/auth/roles";
import { inboxCount } from "@/server/todo/inbox-count";

async function CountedInbox({ role }: { role: Role }) {
  const actor = await requireRole(role);
  const [t, { todo, fresh }] = await Promise.all([getTranslations("shell"), inboxCount(actor)]);
  // Someone who has moved out has nothing left to do. Otherwise Updates opens only when it's all there is.
  const updates = actor.tenantState === "former" || (todo === 0 && fresh > 0);
  const href = `${ROLE_HOME[role]}/inbox`;
  return <IconLink href={updates ? `${href}?tab=updates` : href} label={t("inboxCount", { todo, unread: fresh })} icon={Inbox} badge={todo + fresh} />;
}

/** The Inbox button with its count: To do and unread Updates (`inboxCount()`). It works before the count is in, so Home never waits for it. */
export async function InboxButton({ role }: { role: Role }) {
  const t = await getTranslations("shell");
  return (
    <Suspense fallback={<IconLink href={`${ROLE_HOME[role]}/inbox`} label={t("inbox")} icon={Inbox} />}>
      <CountedInbox role={role} />
    </Suspense>
  );
}

/** The account button and the Inbox button, shared by every role's home header. */
export async function HeaderActions({ role }: { role: Role }) {
  const t = await getTranslations("shell");
  const session = await currentSession();
  const initial = firstName(session?.user.name).charAt(0).toLocaleUpperCase() || "?";
  const home = ROLE_HOME[role];
  return (
    <>
      <InboxButton role={role} />
      <AvatarLink href={`${home}/account`} label={t("account")} initial={initial} />
    </>
  );
}

/**
 * Home and Today headers (Main, OwnerHome, CareToday boards): today's date in
 * the kos's time zone, "Hi, {first name}", Inbox and the avatar. The kos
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
