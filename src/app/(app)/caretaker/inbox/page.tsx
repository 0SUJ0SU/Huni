import { getLocale } from "next-intl/server";
import { parseLocale } from "@/i18n/config";
import { requireRole } from "@/server/auth/require-role";
import { checksDue } from "@/server/checks/due";
import { InboxView } from "../../_shell/inbox-view";
import { CareTodoList } from "../_todo/todo-list";

/** The caretaker's Inbox: To do for every kos they look after, since the Inbox has no switcher. */
export default async function CaretakerInboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireRole("caretaker");
  const { tab } = await searchParams;
  let list;
  if (tab !== "updates") {
    const [checks, locale] = await Promise.all([checksDue(actor, actor.caretakerKosIds), getLocale().then(parseLocale)]);
    if (checks.length > 0) list = <CareTodoList checks={checks} showKos={actor.caretakerKosIds.length > 1} locale={locale} />;
  }
  return <InboxView role="caretaker" tab={tab} todo={list} />;
}
