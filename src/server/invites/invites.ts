import "server-only";
import { and, asc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { type IsoDate, maxDate } from "@/lib/dates";
import { isViolation } from "../db/errors";
import { inviteCode, room, roomType, tenancy } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotFound, Refused } from "../errors";
import { isoDate } from "../input";
import { loadKos } from "../kos/load";
import type { Action } from "../permissions/actions";
import type { Actor } from "../permissions/can";
import { occupantsFrom, staysReachedFrom } from "../rooms/rent-change";
import { generateInviteCode } from "./code";
import { openCode } from "./open-codes";

export type CreatedInvite = { inviteId: string; code: string; expiresAt: Date };

type InviteRow = typeof inviteCode.$inferSelect;
type NewInvite = Omit<typeof inviteCode.$inferInsert, "code">;

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

/** With 31^6 possible tails a second try is already rare. */
const CODE_ATTEMPTS = 5;

/**
 * Codes are unique across every org, but RLS hides other orgs' codes, so a
 * clash only shows as the unique index failing. Each try runs in a savepoint
 * and the next one draws a new code.
 */
export async function insertWithFreshCode(
  tx: OrgTx,
  values: NewInvite,
  kosName: string,
  generate: (kosName: string) => string = generateInviteCode,
): Promise<CreatedInvite> {
  for (let attempt = 1; ; attempt++) {
    const code = generate(kosName);
    try {
      const [row] = await tx.transaction((sp) =>
        sp.insert(inviteCode).values({ ...values, code }).returning({ id: inviteCode.id, code: inviteCode.code, expiresAt: inviteCode.expiresAt }),
      );
      return { inviteId: row!.id, code: row!.code, expiresAt: row!.expiresAt };
    } catch (error) {
      if (!isViolation(error, "invite_code_code_unique") || attempt >= CODE_ATTEMPTS) throw error;
    }
  }
}

/**
 * Whether a room can take one more tenant code for a move-in on `moveInOn`:
 * its type's max occupants, less the people living there on or after that
 * day, less its open tenant codes. It's `room-full` when people alone fill
 * the room, and `code-open` when an open code holds the last space. The owner
 * shares or regenerates that code instead.
 */
async function checkSpace(tx: OrgTx, roomRow: { id: string; name: string; maxOccupants: number }, moveInOn: IsoDate): Promise<void> {
  const stays = await staysReachedFrom(tx, [roomRow.id], moveInOn);
  const occupants = new Set(
    (
      await occupantsFrom(
        tx,
        stays.map((s) => s.tenancyId),
        moveInOn,
      )
    ).map((o) => o.memberId),
  ).size;
  if (occupants >= roomRow.maxOccupants) throw new Refused("room-full", { roomId: roomRow.id, room: roomRow.name });
  const [open] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(inviteCode)
    .where(and(eq(inviteCode.roomId, roomRow.id), eq(inviteCode.kind, "tenant"), openCode));
  if (occupants + open!.count >= roomRow.maxOccupants) throw new Refused("code-open", { roomId: roomRow.id });
}

/**
 * The stay a tenant code dated `moveInOn` joins: the room's first stay that's
 * still open or upcoming on that date. Null when the room is free then.
 */
export async function stayToJoin(tx: OrgTx, roomId: string, moveInOn: IsoDate) {
  const [stay] = await tx
    .select({ id: tenancy.id, startsOn: tenancy.startsOn, endsOn: tenancy.endsOn })
    .from(tenancy)
    .where(and(eq(tenancy.roomId, roomId), or(isNull(tenancy.endsOn), gte(tenancy.endsOn, moveInOn))))
    .orderBy(asc(tenancy.startsOn))
    .limit(1);
  return stay ?? null;
}

/**
 * The date a tenant code really moves someone in. A date before a stay that's
 * already booked becomes that stay's first day. app_invite_lookup() (migration
 * 0010) shows the same date on the Join card.
 */
async function moveInDate(tx: OrgTx, roomId: string, moveInOn: IsoDate): Promise<IsoDate> {
  const stay = await stayToJoin(tx, roomId, moveInOn);
  return stay ? maxDate(moveInOn, stay.startsOn) : moveInOn;
}

/** Locked, so two invites or joins for one room go one after the other. */
export async function lockRoom(tx: OrgTx, roomId: string) {
  const [row] = await tx
    .select({
      id: room.id,
      name: room.name,
      kosId: room.kosId,
      archivedAt: room.archivedAt,
      status: room.status,
      rentOverride: room.rentOverride,
      maxOccupants: roomType.maxOccupants,
      price: roomType.price,
    })
    .from(room)
    .innerJoin(roomType, and(eq(roomType.id, room.roomTypeId), eq(roomType.orgId, room.orgId)))
    .where(eq(room.id, roomId))
    .for("update", { of: room });
  if (!row) throw new NotFound("room");
  return row;
}

/**
 * A code for one room and one move-in date, past dates included. One open
 * code per free space. A date before a stay already booked in the room is
 * saved as that stay's first day, the date the tenant will really move in.
 */
export async function createTenantInvite(actor: Actor, roomId: string, input: { moveInOn: IsoDate }): Promise<CreatedInvite> {
  const asked = isoDate(input.moveInOn, "moveInOn");
  return withOrg(scopeOf(actor), async (tx) => {
    const target = await lockRoom(tx, roomId);
    assertCan(actor, "invite.tenant.create", target.kosId);
    if (target.archivedAt) throw new Refused("room-archived");
    const moveInOn = await moveInDate(tx, roomId, asked);
    await checkSpace(tx, target, moveInOn);
    const kosRow = await loadKos(tx, target.kosId);
    return insertWithFreshCode(
      tx,
      { orgId: actor.orgId, kind: "tenant", kosId: target.kosId, roomId, moveInOn, createdBy: actor.memberId },
      kosRow.name,
    );
  });
}

/** A code for one kos. The owner can have as many open as they like, one per person. */
export async function createCaretakerInvite(actor: Actor, kosId: string): Promise<CreatedInvite> {
  assertCan(actor, "invite.caretaker.create", kosId);
  return withOrg(scopeOf(actor), async (tx) => {
    const kosRow = await loadKos(tx, kosId);
    return insertWithFreshCode(tx, { orgId: actor.orgId, kind: "caretaker", kosId, createdBy: actor.memberId }, kosRow.name);
  });
}

async function loadInvite(tx: OrgTx, inviteId: string): Promise<InviteRow> {
  const [row] = await tx.select().from(inviteCode).where(eq(inviteCode.id, inviteId)).for("update");
  if (!row) throw new NotFound("invite");
  return row;
}

const revokeAction = (kind: InviteRow["kind"]): Action => (kind === "tenant" ? "invite.tenant.revoke" : "invite.caretaker.revoke");
const createAction = (kind: InviteRow["kind"]): Action => (kind === "tenant" ? "invite.tenant.create" : "invite.caretaker.create");

/**
 * Cancels the code, unless it's already cancelled or expired, and makes a new
 * one for the same room and move-in date, or the same kos. A tenant code can
 * take a new `moveInOn` (Invite a tenant's date, changed before "Make a new
 * code"). A used code is refused (`code-used`).
 */
export async function regenerateInvite(actor: Actor, inviteId: string, input: { moveInOn?: IsoDate } = {}): Promise<CreatedInvite> {
  const asked = input.moveInOn === undefined ? undefined : isoDate(input.moveInOn, "moveInOn");
  return withOrg(scopeOf(actor), async (tx) => {
    const old = await loadInvite(tx, inviteId);
    assertCan(actor, revokeAction(old.kind), old.kosId);
    assertCan(actor, createAction(old.kind), old.kosId);
    if (old.usedAt) throw new Refused("code-used");
    if (!old.revokedAt) await tx.update(inviteCode).set({ revokedAt: new Date() }).where(eq(inviteCode.id, inviteId));
    let moveInOn = old.moveInOn;
    if (old.kind === "tenant") {
      const target = await lockRoom(tx, old.roomId!);
      if (target.archivedAt) throw new Refused("room-archived");
      moveInOn = await moveInDate(tx, target.id, asked ?? old.moveInOn!);
      await checkSpace(tx, target, moveInOn);
    }
    const kosRow = await loadKos(tx, old.kosId);
    return insertWithFreshCode(
      tx,
      { orgId: actor.orgId, kind: old.kind, kosId: old.kosId, roomId: old.roomId, moveInOn, createdBy: actor.memberId },
      kosRow.name,
    );
  });
}

/** Cancelling a code that's already cancelled or expired changes nothing. A used one is refused. */
export async function revokeInvite(actor: Actor, inviteId: string): Promise<void> {
  await withOrg(scopeOf(actor), async (tx) => {
    const row = await loadInvite(tx, inviteId);
    assertCan(actor, revokeAction(row.kind), row.kosId);
    if (row.usedAt) throw new Refused("code-used");
    if (row.revokedAt) return;
    await tx.update(inviteCode).set({ revokedAt: new Date() }).where(eq(inviteCode.id, inviteId));
  });
}
