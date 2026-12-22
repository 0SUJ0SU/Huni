import "server-only";
import { and, eq } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import type { KosTimeZone, Rupiah } from "@/i18n/format";
import { inviteCode, kos, room, roomType } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import { assertCan, NotFound } from "../errors";
import type { Actor } from "../permissions/can";
import { roomPrice } from "../rooms/price";

export type InviteState = "open" | "used" | "revoked" | "expired";

export type InviteDetail = {
  id: string;
  code: string;
  kind: "tenant" | "caretaker";
  kosId: string;
  kosName: string;
  timeZone: KosTimeZone;
  /** Tenant codes only. The price is what new tenants pay there. */
  room: { id: string; name: string; groupLabel: string | null; typeName: string; price: Rupiah } | null;
  moveInOn: IsoDate | null;
  expiresAt: string;
  state: InviteState;
};

/** Used beats cancelled beats expired, so a code used before it lapsed still reads as used. */
export function inviteState(row: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, now: Date): InviteState {
  if (row.usedAt) return "used";
  if (row.revokedAt) return "revoked";
  return row.expiresAt <= now ? "expired" : "open";
}

/** One code, for Invite a tenant and the print page. Only someone who may make this kind of code for its kos reads it. */
export async function inviteDetail(actor: Actor, inviteId: string, now: Date = new Date()): Promise<InviteDetail> {
  const [row] = await withOrg({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
    tx
      .select({
        invite: inviteCode,
        kosName: kos.name,
        timeZone: kos.timezone,
        room: { id: room.id, name: room.name, groupLabel: room.groupLabel, rentOverride: room.rentOverride },
        type: { name: roomType.name, price: roomType.price },
      })
      .from(inviteCode)
      .innerJoin(kos, and(eq(kos.id, inviteCode.kosId), eq(kos.orgId, inviteCode.orgId)))
      .leftJoin(room, and(eq(room.id, inviteCode.roomId), eq(room.orgId, inviteCode.orgId)))
      .leftJoin(roomType, and(eq(roomType.id, room.roomTypeId), eq(roomType.orgId, room.orgId)))
      .where(eq(inviteCode.id, inviteId)),
  );
  if (!row) throw new NotFound("invite");
  const { invite } = row;
  assertCan(actor, invite.kind === "tenant" ? "invite.tenant.create" : "invite.caretaker.create", invite.kosId);
  return {
    id: invite.id,
    code: invite.code,
    kind: invite.kind,
    kosId: invite.kosId,
    kosName: row.kosName,
    timeZone: row.timeZone,
    room:
      row.room && row.type
        ? {
            id: row.room.id,
            name: row.room.name,
            groupLabel: row.room.groupLabel,
            typeName: row.type.name,
            price: roomPrice({ rentOverride: row.room.rentOverride }, { price: row.type.price }),
          }
        : null,
    moveInOn: invite.moveInOn,
    expiresAt: invite.expiresAt.toISOString(),
    state: inviteState(invite, now),
  };
}
