import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import { auth, ensureAuthReady } from "../auth/better-auth";
import { liveMemberships, tenantStandingIn } from "../auth/member-standing";
import type { Role } from "../auth/roles";
import { caretakerAssignment, kos } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";

/** One row of "Choose a place": the org, the role, and the kos (and room) that describe it. */
export type Place = {
  orgId: string;
  orgName: string;
  role: Role;
  /** The owner's active kos, the caretaker's assigned kos, or the tenant's kos, oldest first. */
  kosNames: string[];
  /** The tenant's current or upcoming room; null for a former tenant. */
  roomName: string | null;
};

type Membership = { id: string; organizationId: string; role: string; createdAt: Date };

/**
 * Every place the signed-in user belongs to (spec section 10, Choose a place),
 * last used first, then newest membership first. Memberships and org names
 * come through Better Auth; kos and rooms through withOrg(), one org at a time.
 * A membership that has ended isn't a place. Null when signed out.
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

  const now = new Date();
  const live = await liveMemberships(
    userId,
    memberships.filter((m) => names.has(m.organizationId)),
    now,
  );
  const places = await Promise.all(
    live.map(async (m) => {
      const role = m.role as Role;
      const detail = await withOrg({ orgId: m.organizationId, userId }, (tx) => kosFor(tx, role, m.id, now));
      const place: Place = { orgId: m.organizationId, orgName: names.get(m.organizationId)!, role, ...detail };
      return { place, joined: new Date(m.createdAt).getTime() };
    }),
  );

  return places
    .sort((a, b) => Number(b.place.orgId === lastOrgId) - Number(a.place.orgId === lastOrgId) || b.joined - a.joined)
    .map((p) => p.place);
}

async function kosFor(tx: OrgTx, role: Role, memberId: string, now: Date): Promise<{ kosNames: string[]; roomName: string | null }> {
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
  const found = await tenantStandingIn(tx, memberId, now);
  if (!found) return { kosNames: [], roomName: null };
  const { standing, stays } = found;
  const home = stays.find((s) => s.kosId === standing.kosId)!;
  const room = standing.roomId ? stays.find((s) => s.roomId === standing.roomId) : undefined;
  return { kosNames: [home.kosName], roomName: room?.roomName ?? null };
}
