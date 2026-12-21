import type { StorageDriver } from "./driver";

export const PREVIEW_PREFIX = "preview/";

/**
 * Deletes every file previews uploaded. Vercel Cron only runs on production,
 * so nothing else ever cleans `preview/`. Production's files and `seed/` are
 * never touched.
 */
export function clearPreviewFiles(driver: StorageDriver): Promise<number> {
  return driver.deletePrefix(PREVIEW_PREFIX);
}
