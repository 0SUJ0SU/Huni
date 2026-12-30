import "server-only";
import { sql } from "drizzle-orm";
import { checksDueSql } from "../checks/due";
import { withOrg } from "../db/with-org";
import { assertCan } from "../errors";
import { unreadNoticesSql, unreadSql } from "../notifications/read";
import { type Actor, can } from "../permissions/can";
import { ownerTodoSql } from "./owner";

export type InboxCount = {
  todo: number;
  /** Every unread Update, as Updates shows them. */
  unread: number;
  /** Those that aren't about a notice To do already lists. The button adds these to `todo`. */
  fresh: number;
};

/**
 * What the Inbox button and the Inbox's two segments count: every To do row
 * the Inbox lists, whatever the kos switcher shows, and unread Updates from
 * the last 60 days. A notice waiting in To do counts once on the button, so its
 * unread Update is left out of `fresh`. Tenants have no To do until Phase 2. One statement.
 */
export async function inboxCount(actor: Actor, now: Date = new Date()): Promise<InboxCount> {
  assertCan(actor, "notification.read", undefined, { memberId: actor.memberId });
  const at = now.toISOString();
  const kosIds = Object.keys(actor.kos).filter((id) => can(actor, "check.perform", id));
  const todo =
    kosIds.length === 0
      ? sql`0`
      : actor.role === "owner"
        ? sql`(select json_array_length(t."moveRequests") + json_array_length(t."notices") + json_array_length(t."checks") from (${ownerTodoSql(kosIds, at)}) t)`
        : sql`(select count(*)::int from (${checksDueSql(kosIds, at)}) t)`;
  return withOrg({ orgId: actor.orgId, userId: actor.userId }, async (tx) => {
    const { rows } = await tx.execute<Omit<InboxCount, "fresh"> & { inTodo: number }>(sql`select ${todo} as "todo", ${unreadSql(actor, now)} as "unread",
      ${actor.role === "owner" && kosIds.length > 0 ? unreadNoticesSql(actor, kosIds, now) : sql`0`} as "inTodo"`);
    const { inTodo, ...count } = rows[0]!;
    return { ...count, fresh: count.unread - inTodo };
  });
}
