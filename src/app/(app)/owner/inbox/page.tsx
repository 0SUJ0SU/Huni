import { getLocale } from "next-intl/server";
import { parseLocale } from "@/i18n/config";
import { requireRole } from "@/server/auth/require-role";
import { kosOptions } from "@/server/kos/selection";
import { ownerTodo } from "@/server/todo/owner";
import { InboxView } from "../../_shell/inbox-view";
import { OwnerTodoList, todoCount } from "../_todo/todo-list";

/** The owner's Inbox: To do for every active kos, whatever the switcher shows, since the Inbox has no switcher. */
export default async function OwnerInboxPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireRole("owner");
  const { tab } = await searchParams;
  let list;
  if (tab !== "updates") {
    const [kos, locale] = await Promise.all([kosOptions(actor), getLocale().then(parseLocale)]);
    const todo = await ownerTodo(actor, kos.map((k) => k.id));
    if (todoCount(todo) > 0) list = <OwnerTodoList todo={todo} showKos={kos.length > 1} locale={locale} />;
  }
  return <InboxView actor={actor} tab={tab} todo={list} />;
}
