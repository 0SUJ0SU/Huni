import "server-only";
// Keep @better-auth/core at exactly the same version as better-auth: this relies
// on both sharing one transaction context.
import { runWithTransaction } from "@better-auth/core/context";
import { auth, ensureAuthReady } from "./better-auth";

/**
 * Creates an org with the signed-in user as its owner and makes it the active
 * org. Better Auth's /organization/create writes the org and the member row
 * one after the other; running it inside runWithTransaction makes the two one
 * transaction, so a failure never leaves an org without an owner.
 */
export async function createOwnedOrg(headers: Headers, org: { name: string; slug: string }): Promise<{ orgId: string }> {
  await ensureAuthReady();
  const ctx = await auth.$context;
  const created = await runWithTransaction(ctx.adapter, () => auth.api.createOrganization({ body: org, headers }));
  if (!created) throw new Error("Better Auth returned no organization");
  return { orgId: created.id };
}
