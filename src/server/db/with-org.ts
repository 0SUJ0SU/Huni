import "server-only";
import { sql } from "drizzle-orm";
import { type AppDb, ensureSafeAppRole, getAppDb } from "./app-client";

export type OrgContext = {
  orgId: string;
  userId: string;
};

/** The transaction handle passed to `withOrg()` callbacks. */
export type OrgTx = Parameters<Parameters<AppDb["transaction"]>[0]>[0];

/**
 * Runs `fn` in a transaction on the app client (app_user, RLS applies) with the
 * org context set for that transaction only (spec section 6).
 *
 * - `set_config(..., true)` is transaction-local, so a pooled connection never
 *   carries one org's context into the next transaction.
 * - Commits when `fn` resolves, rolls back when it throws.
 * - Anything that must happen after commit (Pusher, later) is returned from `fn`
 *   and run by the caller once this resolves.
 *
 * Every query on an org-owned table goes through here.
 */
export async function withOrg<T>(ctx: OrgContext, fn: (tx: OrgTx) => Promise<T>): Promise<T> {
  if (typeof ctx.orgId !== "string" || ctx.orgId.trim() === "") {
    throw new Error("withOrg: orgId is required");
  }
  if (typeof ctx.userId !== "string" || ctx.userId.trim() === "") {
    throw new Error("withOrg: userId is required");
  }
  await ensureSafeAppRole();
  return getAppDb().transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.org_id', ${ctx.orgId}, true), set_config('app.user_id', ${ctx.userId}, true)`,
    );
    return fn(tx);
  });
}

/**
 * A transaction before there's an org: joining with a code (spec section 6,
 * "Pre-org lookups"). Sets `app.user_id` (or nothing when signed out) and
 * leaves `app.org_id` empty, so every org table shows no rows; only the named
 * SECURITY DEFINER functions answer anything. `setOrgContext()` moves the
 * same transaction into an org once the code says which one.
 */
export async function withoutOrg<T>(ctx: { userId: string | null }, fn: (tx: OrgTx) => Promise<T>): Promise<T> {
  if (ctx.userId !== null && (typeof ctx.userId !== "string" || ctx.userId.trim() === "")) {
    throw new Error("withoutOrg: userId must be a user id or null");
  }
  await ensureSafeAppRole();
  return getAppDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.org_id', '', true), set_config('app.user_id', ${ctx.userId ?? ""}, true)`);
    return fn(tx);
  });
}

/** Sets the org for the rest of a `withoutOrg()` transaction, once a claimed code has named it. */
export async function setOrgContext(tx: OrgTx, orgId: string): Promise<void> {
  if (typeof orgId !== "string" || orgId.trim() === "") throw new Error("setOrgContext: orgId is required");
  await tx.execute(sql`select set_config('app.org_id', ${orgId}, true)`);
}
