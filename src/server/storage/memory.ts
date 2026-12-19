import type { StorageDriver } from "./driver";

type Entry = { bytes: Uint8Array; contentType: string };

// On globalThis, so every module copy Next.js loads in one server process shares the files.
const store = ((globalThis as { __huniMemoryStorage?: Map<string, Entry> }).__huniMemoryStorage ??= new Map());

export const memoryDriver: StorageDriver = {
  name: "memory",
  async put(path, bytes, contentType) {
    store.set(path, { bytes: bytes.slice(), contentType });
  },
  async get(path) {
    const entry = store.get(path);
    if (!entry) return null;
    return {
      contentType: entry.contentType,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(entry.bytes.slice());
          controller.close();
        },
      }),
    };
  },
  async delete(paths) {
    for (const path of paths) store.delete(path);
  },
  async deletePrefix(prefix) {
    let deleted = 0;
    for (const path of [...store.keys()]) {
      if (path.startsWith(prefix) && store.delete(path)) deleted++;
    }
    return deleted;
  },
  async exists(path) {
    return store.has(path);
  },
};
