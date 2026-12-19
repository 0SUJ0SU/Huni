import { and, eq } from "drizzle-orm";
import { vi } from "vitest";
import { getAdminDb } from "@/server/db/admin-client";
import { moveRequest, notification, occupancy, tenancy } from "@/server/db/schema/huni";
import { Refused } from "@/server/errors";
import type { Actor } from "@/server/permissions/can";
import { actorOf } from "./actors";
import { insertMember, insertStay } from "./orgs";

// These tests make dozens of writes each, and CI reaches Neon in Singapore
// from the US, as in tests/helpers/auth.ts. Files importing this get the same
// longer per-test timeout.
vi.setConfig({ testTimeout: 90_000 });

/** The refusal a write threw, or a failure if it didn't refuse. */
export async function refusal(promise: Promise<unknown>): Promise<{ code: string; params: Record<string, unknown> }> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof Refused)) throw new Error(`Expected a refusal, got ${String(error)}`);
  return { code: error.code, params: error.params };
}

export type Living = { memberId: string; userId: string; occupancyIds: string[]; tenancyId: string; actor: () => Promise<Actor> };

/** New tenants sharing one stay in a room from `startsOn`. */
export async function tenantsIn(
  org: { orgId: string },
  roomId: string,
  startsOn: string,
  count = 1,
): Promise<{ tenancyId: string; people: Living[] }> {
  const members = [];
  for (let i = 0; i < count; i++) members.push(await insertMember(org.orgId, "tenant", "stay"));
  const stay = await insertStay(getAdminDb(), { orgId: org.orgId, roomId, memberIds: members.map((m) => m.memberId), startsOn });
  return {
    tenancyId: stay.tenancyId,
    people: members.map((m, i) => ({
      ...m,
      occupancyIds: [stay.occupancyIds[i]!],
      tenancyId: stay.tenancyId,
      actor: () => actorOf(org.orgId, m, "tenant"),
    })),
  };
}

export async function updatesFor(memberId: string, kind?: string) {
  const rows = await getAdminDb()
    .select()
    .from(notification)
    .where(kind ? and(eq(notification.memberId, memberId), eq(notification.kind, kind)) : eq(notification.memberId, memberId));
  return rows;
}

export async function occupanciesOf(memberId: string) {
  return getAdminDb().select().from(occupancy).where(eq(occupancy.memberId, memberId)).orderBy(occupancy.startsOn);
}

export async function stayRow(tenancyId: string) {
  const [row] = await getAdminDb().select().from(tenancy).where(eq(tenancy.id, tenancyId));
  return row ?? null;
}

export async function requestRow(requestId: string) {
  const [row] = await getAdminDb().select().from(moveRequest).where(eq(moveRequest.id, requestId));
  return row!;
}
