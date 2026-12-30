import { Check, Newspaper } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { ScreenHeader } from "@/components/screen-header";
import { ROLE_HOME } from "@/server/auth/paths";
import { updatesOf } from "@/server/notifications/read";
import type { Actor } from "@/server/permissions/can";
import { inboxCount } from "@/server/todo/inbox-count";
import { InboxSegments } from "./inbox-segments";
import { UpdatesList } from "./updates-list";

/**
 * Inbox (Inbox and InboxUpdates boards), for every role: back to home, To do
 * and Updates as segments with their counts, and each one's list or empty
 * state. `todo` is the role's To do when it has anything in it.
 */
export async function InboxView({ actor, tab, todo }: { actor: Actor; tab: string | undefined; todo?: ReactNode }) {
  const { role } = actor;
  const showUpdates = tab === "updates";
  const [t, count, updates] = await Promise.all([getTranslations(), inboxCount(actor), showUpdates ? updatesOf(actor) : []]);
  const home = ROLE_HOME[role];
  return (
    <>
      <ScreenHeader
        variant="sub"
        title={t("shell.inboxPage.title")}
        backHref={home}
        backLabel={t("common.button.back")}
        below={<InboxSegments path={`${home}/inbox`} updates={showUpdates} todo={count.todo} unread={count.unread} />}
      />
      {showUpdates ? (
        updates.length > 0 ? (
          <UpdatesList actor={actor} updates={updates} />
        ) : (
          <EmptyState icon={Newspaper} title={t("shell.inboxPage.updatesEmpty.title")} text={t(`shell.inboxPage.updatesEmpty.${role}`)} />
        )
      ) : todo ? (
        todo
      ) : (
        <EmptyState icon={Check} title={t("shell.inboxPage.todoEmpty.title")} text={t(`shell.inboxPage.todoEmpty.${role}`)} />
      )}
    </>
  );
}
