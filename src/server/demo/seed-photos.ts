import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_CHECK_AREAS } from "../db/schema/huni";
import { SEED_PREFIX, type StorageDriver } from "../storage/driver";
import type { DefaultCheckArea } from "./fixture";

/** Where the photos sit in the repo, from the project root. */
export const SEED_PHOTO_DIR = "src/server/demo/seed-photos";

/** Every demo shares these files. Nothing deletes `seed/`. */
export function seedPhotoPath(area: DefaultCheckArea): string {
  return `${SEED_PREFIX}checks/${area}.jpg`;
}

export const SEED_PHOTOS = DEFAULT_CHECK_AREAS.map((area) => ({ path: seedPhotoPath(area), file: `${area}.jpg` }));

const readSeedPhoto = (file: string) => readFile(join(process.cwd(), SEED_PHOTO_DIR, file));

/** Uploads the photos a store doesn't have yet. Running it again changes nothing. */
export async function uploadSeedPhotos(
  driver: StorageDriver,
  read: (file: string) => Promise<Uint8Array> = readSeedPhoto,
): Promise<{ uploaded: string[]; present: string[] }> {
  const uploaded: string[] = [];
  const present: string[] = [];
  for (const photo of SEED_PHOTOS) {
    if (await driver.exists(photo.path)) {
      present.push(photo.path);
      continue;
    }
    await driver.put(photo.path, new Uint8Array(await read(photo.file)), "image/jpeg");
    uploaded.push(photo.path);
  }
  return { uploaded, present };
}
