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

/** Demo seed photos, shared by every environment and never deleted. */
export const SEED_PREFIX = "seed/";

/**
 * A new path for an area's photo. The random part makes each upload a new
 * file, so a replaced photo never comes back from a cache.
 */
export function checkPhotoPath(orgId: string, checkId: string, itemId: string, type: ImageType): string {
  return `${orgPrefix(orgId)}checks/${checkId}/${itemId}-${randomBytes(8).toString("hex")}.${EXTENSIONS[type]}`;
}

const EXTENSIONS: Record<ImageType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Browsers compress photos to about 200 KB. This stays under Vercel's 4.5 MB request body limit. */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

export type ImageType = "image/jpeg" | "image/png" | "image/webp";

/** The image type from the file's first bytes. Null for anything else, whatever it claims to be. */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  // RIFF....WEBP
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  return null;
}
