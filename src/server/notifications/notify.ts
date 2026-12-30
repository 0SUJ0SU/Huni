import type { IsoDate } from "@/lib/dates";
import type { Rupiah } from "@/i18n/format";
import type { OrgTx } from "../db/with-org";
import { notification } from "../db/schema/huni";

/** `cancelled` is an approved move the owner undid, with the date it would have been. */
export type MoveDecision = { outcome: "approved" | "cancelled"; moveOn: IsoDate } | { outcome: "declined"; moveOn: null };

/** The approved move a notice cancelled, if there was one. `withMemberId` was moving too. */
export type CancelledByNotice = { moveRoomId: string; moveOn: IsoDate; withMemberId: string | null } | { moveRoomId?: undefined };

/**
 * Every kind of Update and its params. Params are ids, dates and amounts only.
 * Names and text are read live when the row is shown, so nothing goes stale.
 */
export type NotificationParams = {
  "tenant.joined": { memberId: string; roomId: string };
  "caretaker.joined": { memberId: string };
  "moveRequest.decided": { requestId: string; toRoomId: string } & MoveDecision;
  "room.freed": { roomId: string; freeFrom: IsoDate };
  "moveOut.sent": { noticeId: string; memberId: string; lastDay: IsoDate } & CancelledByNotice;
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
 * Writes Updates in the transaction of the event they report, so the event and
 * its Updates are kept or dropped together. RLS refuses any org but the one
 * withOrg() set.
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
