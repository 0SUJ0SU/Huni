import type { IsoDate } from "@/lib/dates";
import type { Rupiah } from "@/i18n/format";
import type { OrgTx } from "../db/with-org";
import { notification } from "../db/schema/huni";

/**
 * Every kind of Update and its params (spec section 10, Inbox). Params are
 * ids, dates and amounts only, never names or text: those are read live when
 * the row is shown, so nothing goes stale.
 */
export type NotificationParams = {
  "tenant.joined": { memberId: string; roomId: string };
  "caretaker.joined": { memberId: string };
  "moveRequest.decided": { requestId: string; toRoomId: string; approved: boolean; moveOn: IsoDate | null };
  "room.freed": { roomId: string; freeFrom: IsoDate };
  "moveOut.sent": { noticeId: string; memberId: string; lastDay: IsoDate };
  "moveOut.withdrawn": { noticeId: string; memberId: string };
  "moveOut.confirmed": { noticeId: string; lastDay: IsoDate };
  "moveOut.cancelled": { noticeId: string };
  "stay.moved": { fromRoomId: string; toRoomId: string; moveOn: IsoDate };
  "stay.ended": { roomId: string; lastDay: IsoDate };
  "price.changed": { tenancyId: string; roomId: string; amount: Rupiah; fromDate: IsoDate };
};

export type NotificationKind = keyof NotificationParams;

export const NOTIFICATION_KINDS = [
  "tenant.joined",
  "caretaker.joined",
  "moveRequest.decided",
  "room.freed",
  "moveOut.sent",
  "moveOut.withdrawn",
  "moveOut.confirmed",
  "moveOut.cancelled",
  "stay.moved",
  "stay.ended",
  "price.changed",
] as const satisfies readonly NotificationKind[];

export type Notice<K extends NotificationKind = NotificationKind> = K extends NotificationKind
  ? { kind: K; memberId: string; kosId: string; params: NotificationParams[K] }
  : never;

/**
 * Writes Updates in the transaction of the event they report (spec section 5,
 * notification), so an event and its Updates are kept or dropped together.
 * The org comes from withOrg(); RLS refuses any other.
 */
export async function notify(tx: OrgTx, orgId: string, notices: readonly Notice[]): Promise<void> {
  if (notices.length === 0) return;
  await tx.insert(notification).values(
    notices.map((n) => ({
      orgId,
      memberId: n.memberId,
      kosId: n.kosId,
      kind: n.kind,
      params: n.params as Record<string, string | number | boolean | null>,
    })),
  );
}
