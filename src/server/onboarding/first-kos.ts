import "server-only";
import { sql } from "drizzle-orm";
import { auth, ensureAuthReady } from "../auth/better-auth";
import { createOwnedOrg } from "../auth/create-org";
import { type MemberLookup, needsFirstKos } from "../auth/session";
import { newId } from "../db/id";
import { kos } from "../db/schema/huni";
import { withOrg } from "../db/with-org";
import type { KosTimeZone } from "@/i18n/format";
import { type Actor, can } from "../permissions/can";

export type FirstKos = { name: string; address: string; timeZone: KosTimeZone };

/** A URL-safe slug from the kos name, made unique with a random tail. */
export function orgSlug(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "kos"}-${newId(6).toLowerCase()}`;
}

/**
 * "Set up your kos" (spec section 10): creates the owner's org, named after
 * the kos, and its first kos in one step. The org and its owner are one Better
 * Auth transaction (createOwnedOrg); the kos is written through withOrg(). If
 * the kos can't be written, the org is deleted again through Better Auth. If
 * the process dies between the two, the owner is left with an org and no kos:
 * needsFirstKos() sends them back to "Set up your kos", and finishFirstKos()
 * writes the kos into that org.
 */
export async function createFirstKos(headers: Headers, input: FirstKos): Promise<{ orgId: string; kosId: string }> {
  await ensureAuthReady();
  const session = await auth.api.getSession({ headers });
  if (!session) throw new Error("Signed out");
  const { orgId } = await createOwnedOrg(headers, { name: input.name, slug: orgSlug(input.name) });
  try {
    const kosId = await insertKos({ orgId, userId: session.user.id }, input);
    return { orgId, kosId };
  } catch (error) {
    await auth.api.deleteOrganization({ body: { organizationId: orgId }, headers }).catch(() => undefined);
    throw error;
  }
}

/**
 * Finishes setup for an owner whose org has no kos: the kos goes into their
 * existing org. Checked again inside the write, under a lock on the org, so a
 * double submit or a stale actor can't add a second kos this way.
 */
export async function finishFirstKos(actor: Actor, input: FirstKos): Promise<{ kosId: string }> {
  if (!needsFirstKos(actor) || !can(actor, "kos.create")) throw new Error("This org already has a kos");
  return { kosId: await insertKos({ orgId: actor.orgId, userId: actor.userId }, input, { onlyIfNone: true }) };
}

/**
 * Who may use "Set up your kos": someone with no membership starts a new org;
 * an owner whose org has no kos finishes theirs. Anyone else: null.
 */
export function setUpStage(lookup: MemberLookup): { stage: "new" } | { stage: "finish"; actor: Actor } | null {
  if (lookup.status === "no-membership") return { stage: "new" };
  if (lookup.status === "member" && needsFirstKos(lookup.actor)) return { stage: "finish", actor: lookup.actor };
  return null;
}

async function insertKos(scope: { orgId: string; userId: string }, input: FirstKos, options: { onlyIfNone?: boolean } = {}): Promise<string> {
  return withOrg(scope, async (tx) => {
    if (options.onlyIfNone) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`first-kos:${scope.orgId}`}))`);
      const [existing] = await tx.select({ id: kos.id }).from(kos).limit(1);
      if (existing) throw new Error("This org already has a kos");
    }
    const [row] = await tx
      .insert(kos)
      .values({ orgId: scope.orgId, name: input.name, address: input.address, timezone: input.timeZone })
      .returning({ id: kos.id });
    return row!.id;
  });
}
