import "server-only";
import * as Sentry from "@sentry/nextjs";
import { eq } from "drizzle-orm";
import { conditionCheck, conditionItem, occupancy } from "../db/schema/huni";
import { type OrgTx, withOrg } from "../db/with-org";
import { assertCan, NotFound, Refused } from "../errors";
import type { Actor } from "../permissions/can";
import { loadOccupancy } from "../stays/booking";
import { checkPhotoPath, cleanJpeg, MAX_PHOTO_BYTES, SEED_PREFIX, storage, type StoredFile } from "../storage";
import { itemOfOpenCheck } from "./checks";

const scopeOf = (actor: Actor) => ({ orgId: actor.orgId, userId: actor.userId });

/** Deletes files that are no longer referenced. A leftover can't be reached, so a failure is only reported. */
async function deleteQuietly(paths: readonly string[]): Promise<void> {
  const own = paths.filter((p) => !p.startsWith(SEED_PREFIX));
  if (own.length === 0) return;
  try {
    await storage().delete(own);
  } catch (error) {
    Sentry.captureException(error, { tags: { area: "storage" } });
  }
}

/**
 * Saves an area's photo while its check is open, replacing any earlier one.
 * The browser always sends a JPEG, so that's all this takes. Location and other
 * data about the photo come out, then it's stored under the org's prefix and
 * linked to the area. If linking fails, the new file is deleted again.
 */
export async function uploadCheckPhoto(actor: Actor, itemId: string, bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw new Refused("photo-too-large", { maxBytes: MAX_PHOTO_BYTES });
  const photo = cleanJpeg(bytes);
  if (!photo) throw new Refused("not-an-image");

  const item = await withOrg(scopeOf(actor), (tx) => itemOfOpenCheck(tx, actor, itemId));
  const path = checkPhotoPath(actor.orgId, item.checkId, item.id);
  try {
    await storage().put(path, photo, "image/jpeg");
  } catch (error) {
    Sentry.captureException(error, { tags: { area: "storage" } });
    throw error;
  }

  let replaced: string | null;
  try {
    replaced = await withOrg(scopeOf(actor), async (tx) => {
      const current = await itemOfOpenCheck(tx, actor, itemId, { lock: true });
      await tx.update(conditionItem).set({ photoPath: path }).where(eq(conditionItem.id, itemId));
      return current.photoPath;
    });
  } catch (error) {
    await deleteQuietly([path]);
    throw error;
  }
  if (replaced) await deleteQuietly([replaced]);
}

/** Everyone who lived in the stay a check belongs to. */
async function occupantsOfCheck(tx: OrgTx, tenancyId: string): Promise<string[]> {
  const rows = await tx.select({ memberId: occupancy.memberId }).from(occupancy).where(eq(occupancy.tenancyId, tenancyId));
  return rows.map((r) => r.memberId);
}

/**
 * The storage path of an area's photo, for someone `check.read` allows: the
 * owner, the kos's caretakers, and the people who lived in that stay. Paths
 * stay on the server. Files go out only through readCheckPhoto().
 */
export async function checkPhotoPathFor(actor: Actor, itemId: string): Promise<string> {
  return withOrg(scopeOf(actor), async (tx) => {
    const [row] = await tx
      .select({ photoPath: conditionItem.photoPath, occupancyId: conditionCheck.occupancyId, tenancyId: conditionCheck.tenancyId })
      .from(conditionItem)
      .innerJoin(conditionCheck, eq(conditionCheck.id, conditionItem.checkId))
      .where(eq(conditionItem.id, itemId));
    if (!row) throw new NotFound("conditionItem");
    const occ = await loadOccupancy(tx, row.occupancyId);
    assertCan(actor, "check.read", occ.kosId, { occupantIds: await occupantsOfCheck(tx, row.tenancyId) });
    if (!row.photoPath) throw new NotFound("photo");
    return row.photoPath;
  });
}

/** The file at a path checkPhotoPathFor() returned. */
export async function readCheckPhoto(path: string): Promise<StoredFile> {
  const file = await storage().get(path);
  if (!file) throw new NotFound("photo");
  return file;
}
