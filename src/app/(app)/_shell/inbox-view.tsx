import { Check, Newspaper } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import { SegmentedNav } from "@/components/segmented-control";
import { ROLE_HOME } from "@/server/auth/paths";
import type { Role } from "@/server/auth/roles";

/**
 * Inbox (Inbox board), for every role: back to home, To do and Updates as
 * segments, and each one's empty state. `todo` is the role's To do when it
 * has anything in it: the owner's so far. Updates arrive in Session 3.
 */
export async function InboxView({ role, tab, todo }: { role: Role; tab: string | undefined; todo?: ReactNode }) {
  const t = await getTranslations();
  const home = ROLE_HOME[role];
  const updates = tab === "updates";
  return (
    <>
      <ScreenHeader
        variant="sub"
        title={t("shell.inboxPage.title")}
        backHref={home}
        backLabel={t("common.button.back")}
        below={
          <SegmentedNav
            label={t("shell.inboxPage.segments")}
            items={[
              { href: `${home}/inbox`, label: t("shell.inboxPage.todo"), current: !updates },
              { href: `${home}/inbox?tab=updates`, label: t("shell.inboxPage.updates"), current: updates },
            ]}
          />
        }
      />
      {updates ? (
        <EmptyState icon={Newspaper} title={t("shell.inboxPage.updatesEmpty.title")} text={t("shell.inboxPage.updatesEmpty.text")} />
      ) : todo ? (
        todo
      ) : (
        <EmptyState icon={Check} title={t("shell.inboxPage.todoEmpty.title")} text={t(`shell.inboxPage.todoEmpty.${role}`)} />
      )}
    </>
  );
}
