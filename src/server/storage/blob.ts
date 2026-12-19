import { BlobNotFoundError, del, get, head, list, put } from "@vercel/blob";
import type { StorageDriver } from "./driver";

// The store is created private, and every call must say so.
const access = "private" as const;

/** One list page, deleted in one request. */
const DELETE_BATCH = 1000;

export const blobDriver: StorageDriver = {
  name: "blob",
  async put(path, bytes, contentType) {
    await put(path, Buffer.from(bytes), { access, contentType, addRandomSuffix: false, allowOverwrite: true });
  },
  async get(path) {
    const result = await get(path, { access });
    if (!result || result.statusCode !== 200) return null;
    return { body: result.stream, contentType: result.blob.contentType };
  },
  async delete(paths) {
    for (let i = 0; i < paths.length; i += DELETE_BATCH) await del(paths.slice(i, i + DELETE_BATCH));
  },
  async deletePrefix(prefix) {
    let deleted = 0;
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor, limit: DELETE_BATCH });
      if (page.blobs.length > 0) {
        await del(page.blobs.map((b) => b.pathname));
        deleted += page.blobs.length;
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return deleted;
  },
  async exists(path) {
    try {
      await head(path);
      return true;
    } catch (error) {
      if (error instanceof BlobNotFoundError) return false;
      throw error;
    }
  },
};
