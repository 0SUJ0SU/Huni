import { actorForMember } from "@/server/auth/session";
import type { Actor } from "@/server/permissions/can";
import type { TestOrg } from "./orgs";

/** The real actor of a test member, as requireMember() would load it now. */
export async function actorOf(
  orgId: string,
  member: { userId: string; memberId: string },
  role: "owner" | "caretaker" | "tenant",
  now?: Date,
): Promise<Actor> {
  const actor = await actorForMember({ orgId, userId: member.userId, memberId: member.memberId, role }, now);
  if (!actor) throw new Error(`The ${role} ${member.memberId} has no access`);
  return actor;
}

/** The owner, caretaker and tenant of a test org. */
export async function actorsOf(org: TestOrg): Promise<{ owner: Actor; caretaker: Actor; tenant: Actor }> {
  const [owner, caretaker, tenant] = await Promise.all([
    actorOf(org.orgId, { userId: org.ownerUserId, memberId: org.ownerMemberId }, "owner"),
    actorOf(org.orgId, { userId: org.caretakerUserId, memberId: org.caretakerMemberId }, "caretaker"),
    actorOf(org.orgId, { userId: org.tenantUserId, memberId: org.tenantMemberId }, "tenant"),
  ]);
  return { owner, caretaker, tenant };
}
