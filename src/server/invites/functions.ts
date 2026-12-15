import "server-only";
import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import type { IsoDate } from "@/lib/dates";
import type { Rupiah } from "@/i18n/format";
import { type OrgTx, withoutOrg } from "../db/with-org";

/**
 * The Join page's pre-org calls (spec section 5): thin wrappers over the
 * SECURITY DEFINER functions in migration 0008. Nothing here reads an org
 * table; the functions answer the least they can.
 */

export type InviteKind = "tenant" | "caretaker";

export type InviteLookup =
  | {
      status: "valid";
      kind: InviteKind;
      kosName: string;
      kosAddress: string;
      /** Tenant codes only. */
      roomName: string | null;
      roomTypeName: string | null;
      /** The room's price for new tenants: its own rent, or its type's. */
      price: Rupiah | null;
      moveInOn: IsoDate | null;
      ownerName: string | null;
    }
  /** "Ask Ibu Sari for a new code": only the owner's name comes back. */
  | { status: "expired" | "used" | "revoked"; ownerName: string | null }
  | { status: "demo" | "not_found" | "rate_limited" };

export type InviteLookupStatus = InviteLookup["status"];

/**
 * Who is trying codes, for the rate limit: an HMAC of the IP, and the user id
 * when signed in, keyed from the auth secret. Neither is stored as typed.
 */
export function joinKeyHash(key: { ip: string; userId: string | null }, secret = process.env.BETTER_AUTH_SECRET): string {
  if (!secret) throw new Error("BETTER_AUTH_SECRET must be set to hash join attempts");
  return createHmac("sha256", `huni-join:${secret}`).update(`${key.ip}|${key.userId ?? ""}`).digest("hex");
}

type LookupRow = {
  status: InviteLookupStatus;
  kind: InviteKind | null;
  kos_name: string | null;
  kos_address: string | null;
  room_name: string | null;
  room_type_name: string | null;
  price: string | number | null;
  move_in_on: string | null;
  owner_name: string | null;
};

/** What the Join page shows for a typed or linked code. Records the attempt. */
export async function lookupInvite(code: string, key: { ip: string; userId: string | null }): Promise<InviteLookup> {
  const keyHash = joinKeyHash(key);
  const row = await withoutOrg({ userId: key.userId }, async (tx) => {
    const { rows } = await tx.execute<LookupRow>(sql`select * from app_invite_lookup(${code}, ${keyHash})`);
    return rows[0];
  });
  if (!row) throw new Error("app_invite_lookup returned no row");
  switch (row.status) {
    case "valid":
      return {
        status: "valid",
        kind: row.kind!,
        kosName: row.kos_name!,
        kosAddress: row.kos_address ?? "",
        roomName: row.room_name,
        roomTypeName: row.room_type_name,
        price: row.price === null ? null : (Number(row.price) as Rupiah),
        moveInOn: row.move_in_on,
        ownerName: row.owner_name,
      };
    case "expired":
    case "used":
    case "revoked":
      return { status: row.status, ownerName: row.owner_name };
    default:
      return { status: row.status };
  }
}

export type InviteClaim =
  | {
      status: "claimed";
      codeId: string;
      orgId: string;
      kind: InviteKind;
      kosId: string;
      roomId: string | null;
      moveInOn: IsoDate | null;
      ownerMemberId: string;
    }
  | { status: "used" | "revoked" | "expired" | "demo" | "not_found" };

type ClaimRow = {
  status: InviteClaim["status"];
  code_id: string | null;
  org_id: string | null;
  kind: InviteKind | null;
  kos_id: string | null;
  room_id: string | null;
  move_in_on: string | null;
  owner_member_id: string | null;
};

/**
 * Claims a code for `userId` inside a `withoutOrg()` transaction for that same
 * user (the function refuses anyone else). Locks the code row until the
 * transaction ends, so a second claim waits and then sees it used.
 */
export async function claimInvite(tx: OrgTx, code: string, userId: string): Promise<InviteClaim> {
  const { rows } = await tx.execute<ClaimRow>(sql`select * from app_invite_claim(${code}, ${userId})`);
  const row = rows[0];
  if (!row) throw new Error("app_invite_claim returned no row");
  if (row.status !== "claimed") return { status: row.status };
  return {
    status: "claimed",
    codeId: row.code_id!,
    orgId: row.org_id!,
    kind: row.kind!,
    kosId: row.kos_id!,
    roomId: row.room_id,
    moveInOn: row.move_in_on,
    ownerMemberId: row.owner_member_id!,
  };
}

/** Gives back a code claimed in the last 10 minutes and never tied to a member. True if it did. */
export async function releaseInvite(codeId: string): Promise<boolean> {
  return withoutOrg({ userId: null }, async (tx) => {
    const { rows } = await tx.execute<{ released: boolean }>(sql`select app_invite_release(${codeId}) as released`);
    return rows[0]?.released === true;
  });
}
