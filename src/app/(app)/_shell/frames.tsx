import type { ReactNode } from "react";
import { TabBar } from "@/components/tab-bar";
import { ROLE_HOME } from "@/server/auth/paths";
import type { Role } from "@/server/auth/roles";
import { getTranslations } from "next-intl/server";
import { roleTabs } from "./tabs";

/** A role's pages: one phone-width column. Each page fades in as it replaces its loading skeleton. */
export function RoleMain({ children }: { children: ReactNode }) {
  return <main className="motion-fade-children mx-auto flex min-h-dvh w-full max-w-app flex-col gap-7 px-4 pt-14 pb-10">{children}</main>;
}

/** The tab pages: the floating tab bar, with room under the content so it never hides the last row. */
export async function TabsFrame({ role, children }: { role: Role; children: ReactNode }) {
  const t = await getTranslations("shell");
  return (
    <>
      <div className="motion-fade-children flex flex-col gap-7 pb-24">{children}</div>
      <TabBar label={t("tabsLabel")} tabs={await roleTabs(role)} home={ROLE_HOME[role]} />
    </>
  );
}
