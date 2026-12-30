import "server-only";
import { randomBytes } from "node:crypto";
import { blobDriver } from "./blob";
import type { StorageDriver } from "./driver";
import { memoryDriver } from "./memory";

export type { StorageDriver, StoredFile } from "./driver";

/** `STORAGE_DRIVER` picks. Without it, Vercel deploys use Blob and everything else keeps files in memory. */
export function storage(): StorageDriver {
  const name = process.env.STORAGE_DRIVER ?? (process.env.VERCEL ? "blob" : "memory");
  if (name === "blob") return blobDriver;
  if (name === "memory") return memoryDriver;
  throw new Error(`Unknown STORAGE_DRIVER "${name}"`);
}

export type StorageEnvironment = "production" | "preview" | "development";

/**
 * Production and previews share one Blob store, and Vercel Cron only runs on
 * production. Every uploaded file sits under its environment, so production's
 * cleanup only touches `production/` and `pnpm storage:clear-preview` empties
 * what previews left behind. Local runs and CI are `development`.
 */
export function storageEnvironment(vercelEnv: string | undefined = process.env.VERCEL_ENV): StorageEnvironment {
  return vercelEnv === "production" || vercelEnv === "preview" ? vercelEnv : "development";
}

/** Everything one org uploaded in this environment. */
export const orgPrefix = (orgId: string, env: StorageEnvironment = storageEnvironment()) => `${env}/org/${orgId}/`;

export { SEED_PREFIX } from "./driver";

/**
 * A new path for an area's photo. The random part makes each upload a new
 * file, so a replaced photo never comes back from a cache.
 */
export function checkPhotoPath(orgId: string, checkId: string, itemId: string): string {
  return `${orgPrefix(orgId)}checks/${checkId}/${itemId}-${randomBytes(8).toString("hex")}.jpg`;
}

export { MAX_PHOTO_BYTES } from "@/lib/photo-limit";

export { cleanJpeg } from "./clean-jpeg";
