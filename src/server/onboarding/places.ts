import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { auth, ensureAuthReady } from "../auth/better-auth";
import { isRole, type Role } from "../auth/roles";
import { caretakerAssignment, kos, occupancy, room } from "../db/schema/huni";
import { withOrg } from "../db/with-org";

/** One row of "Choose a place": the org, the role, and the kos (and room) that describe it. */
export type Place = {
  orgId: string;
  orgName: string;
  role: Role;
  /** The owner's active kos, the caretaker's assigned kos, or the tenant's kos, oldest first. */
  kosNames: string[];
  /** The tenant's room. */
  roomName: string | null;
};

type Membership = { id: string; organizationId: string; role: string; createdAt: Date };

/**
 * Every place the signed-in user belongs to (spec section 10, Choose a place),
 * last used first, then newest membership first. Memberships and org names
 * come through Better Auth; kos and rooms through withOrg(), one org at a time.
 * Null when signed out.
 */
export async function listPlaces(headers: Headers): Promise<Place[] | null> {
  await ensureAuthReady();
  const session = await auth.api.getSession({ headers });
  if (!session) return null;
  const userId = session.user.id;
  const ctx = await auth.$context;
  const [memberships, orgs] = await Promise.all([
    ctx.adapter.findMany<Membership>({ model: "member", where: [{ field: "userId", value: userId }] }),
    auth.api.listOrganizations({ headers }),
  ]);
  const names = new Map(orgs.map((o) => [o.id, o.name]));
  const lastOrgId = (session.user as { lastOrgId?: string | null }).lastOrgId ?? null;

  const places = await Promise.all(
    memberships
      .filter((m) => isRole(m.role) && names.has(m.organizationId))
      .map(async (m) => {
        const role = m.role as Role;
        const detail = await withOrg({ orgId: m.organizationId, userId }, (tx) => kosFor(tx, role, m.id));
        const place: Place = { orgId: m.organizationId, orgName: names.get(m.organizationId)!, role, ...detail };
        return { place, joined: new Date(m.createdAt).getTime() };
      }),
  );

  return places
    .sort((a, b) => Number(b.place.orgId === lastOrgId) - Number(a.place.orgId === lastOrgId) || b.joined - a.joined)
    .map((p) => p.place);
}

type Tx = Parameters<Parameters<typeof withOrg>[1]>[0];

async function kosFor(tx: Tx, role: Role, memberId: string): Promise<{ kosNames: string[]; roomName: string | null }> {
  if (role === "owner") {
    const rows = await tx.select({ name: kos.name }).from(kos).where(isNull(kos.archivedAt)).orderBy(asc(kos.createdAt));
    return { kosNames: rows.map((r) => r.name), roomName: null };
  }
  if (role === "caretaker") {
    const rows = await tx
      .select({ name: kos.name })
      .from(caretakerAssignment)
      .innerJoin(kos, and(eq(kos.id, caretakerAssignment.kosId), eq(kos.orgId, caretakerAssignment.orgId)))
      .where(and(eq(caretakerAssignment.memberId, memberId), isNull(kos.archivedAt)))
      .orderBy(asc(kos.createdAt));
    return { kosNames: rows.map((r) => r.name), roomName: null };
  }
  const [current] = await tx
    .select({ kosName: kos.name, roomName: room.name })
    .from(occupancy)
    .innerJoin(room, and(eq(room.id, occupancy.roomId), eq(room.orgId, occupancy.orgId)))
    .innerJoin(kos, and(eq(kos.id, room.kosId), eq(kos.orgId, room.orgId)))
    .where(and(eq(occupancy.memberId, memberId), isNull(occupancy.endsOn)));
  return current ? { kosNames: [current.kosName], roomName: current.roomName } : { kosNames: [], roomName: null };
}
