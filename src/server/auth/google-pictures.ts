import "server-only";
import { auth, ensureAuthReady } from "./better-auth";

/**
 * Clears the Google picture links saved before Huni stopped keeping them, and
 * the ID tokens that carry the same link. For the daily cron, through Better
 * Auth's own adapter. It finds nothing after its first run in production and
 * can go then.
 */
export async function clearGooglePictures(): Promise<number> {
  await ensureAuthReady();
  const { adapter } = await auth.$context;
  const pictures = await adapter.updateMany({ model: "user", where: [{ field: "image", operator: "ne", value: null }], update: { image: null } });
  const tokens = await adapter.updateMany({ model: "account", where: [{ field: "idToken", operator: "ne", value: null }], update: { idToken: null } });
  return pictures + tokens;
}
