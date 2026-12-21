/** Demo seed photos, shared by every environment and never deleted. */
export const SEED_PREFIX = "seed/";

/** A stored file as a reader gets it. */
export type StoredFile = {
  body: ReadableStream<Uint8Array>;
  contentType: string;
};

/**
 * Where photos live. `blob` is Vercel Blob (a private store). `memory` keeps
 * files in the server process for CI and Playwright. Paths always start with
 * `<environment>/org/<orgId>/` or `seed/`.
 */
export interface StorageDriver {
  readonly name: "blob" | "memory";
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Null when there's no file at that path. */
  get(path: string): Promise<StoredFile | null>;
  /** Missing paths are fine. */
  delete(paths: readonly string[]): Promise<void>;
  /** Deletes every file under a prefix and returns how many went. */
  deletePrefix(prefix: string): Promise<number>;
  /** Whether a file is there, for the idempotent seed upload. */
  exists(path: string): Promise<boolean>;
}
