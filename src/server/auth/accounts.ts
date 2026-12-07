import "server-only";
import { auth, ensureAuthReady } from "./better-auth";

/**
 * Account lookups the auth screens need, all through Better Auth's own
 * adapter (Better Auth tables are never read directly).
 */

/** The email a reset link is for, or null when the link is unknown, used or expired. */
export async function resetTokenEmail(token: string): Promise<string | null> {
  if (!token) return null;
  await ensureAuthReady();
  const ctx = await auth.$context;
  const verification = await ctx.internalAdapter.findVerificationValue(`reset-password:${token}`);
  if (!verification || verification.expiresAt < new Date()) return null;
  const user = await ctx.internalAdapter.findUserById(verification.value);
  return user?.email ?? null;
}

/** Whether the account `userId` has confirmed its email. Unknown ids are never confirmed. */
export async function isEmailConfirmed(userId: string): Promise<boolean> {
  await ensureAuthReady();
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.findUserById(userId);
  return user?.emailVerified === true;
}

/** The id of the account with this email, for "Check your email" after a sign-in that needs confirming. */
export async function userIdForEmail(email: string): Promise<string | null> {
  await ensureAuthReady();
  const ctx = await auth.$context;
  const found = await ctx.internalAdapter.findUserByEmail(email.toLowerCase());
  return found?.user.id ?? null;
}
