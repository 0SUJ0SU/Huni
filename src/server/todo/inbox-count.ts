import "server-only";
import { sql } from "drizzle-orm";
import { checksDueSql } from "../checks/due";
import { withOrg } from "../db/with-org";
import { assertCan } from "../errors";
import { unreadSql } from "../notifications/read";
import { type Actor, can } from "../permissions/can";
import { ownerTodoSql } from "./owner";

export type InboxCount = { todo: number; unread: number };

/**
 * What the Inbox button and the Inbox's two segments count: every To do row
 * the Inbox lists, whatever the kos switcher shows, and unread Updates from
 * the last 60 days. Tenants have no To do until Phase 2. One statement.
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
    const { rows } = await tx.execute<InboxCount>(sql`select ${todo} as "todo", ${unreadSql(actor, now)} as "unread"`);
    return rows[0]!;
  });
}
