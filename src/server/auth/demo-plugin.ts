import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import * as z from "zod";

/**
 * Demo sign-in (spec section 11): sessions for demo users are created on the
 * server, never by password or Google.
 *
 * `demoSignIn` is a Better Auth endpoint with no path
 * (`createAuthEndpoint.serverOnly`), so the router never exposes it over HTTP;
 * only server code calls it, as `auth.api.demoSignIn`. It creates the session
 * with Better Auth's internal adapter and sets the session cookie the normal
 * way, so getSession, the session hooks and requireMember() treat it like any
 * other session.
 */

const demoSignInScope = new AsyncLocalStorage<true>();

/** True only while demoSignIn is creating a session. The session hook refuses demo users otherwise. */
export function isDemoSignIn(): boolean {
  return demoSignInScope.getStore() === true;
}

/** Endpoints a demo user may not use: their email, password and linked accounts are fixed. */
export const DEMO_LOCKED_PATHS = new Set([
  "/change-email",
  "/change-password",
  "/set-password",
  "/link-social",
  "/unlink-account",
  "/delete-user",
]);

export const demoAccountLocked = () =>
  APIError.from("FORBIDDEN", { code: "DEMO_ACCOUNT_LOCKED", message: "Demo accounts can't change their email, password or sign-in methods" });

export const demoSignInOnly = () =>
  APIError.from("FORBIDDEN", { code: "DEMO_SIGN_IN_ONLY", message: "Demo users sign in through Try the demo only" });

export const demoPlugin = () =>
  ({
    id: "huni-demo",
    endpoints: {
      demoSignIn: createAuthEndpoint.serverOnly({ method: "POST", body: z.object({ userId: z.string().min(1) }) }, async (ctx) => {
        const { userId } = ctx.body;
        const user = await ctx.context.internalAdapter.findUserById(userId);
        if (!user || (user as { isDemo?: boolean }).isDemo !== true) {
          throw APIError.from("FORBIDDEN", { code: "NOT_A_DEMO_USER", message: "Only demo users sign in this way" });
        }
        const session = await demoSignInScope.run(true, () => ctx.context.internalAdapter.createSession(user.id));
        if (!session) throw APIError.from("INTERNAL_SERVER_ERROR", { code: "SESSION_NOT_CREATED", message: "Could not create the demo session" });
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ userId: user.id });
      }),
    },
    hooks: {
      before: [
        {
          matcher: (ctx) => DEMO_LOCKED_PATHS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx);
            if ((session?.user as { isDemo?: boolean } | undefined)?.isDemo === true) throw demoAccountLocked();
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
