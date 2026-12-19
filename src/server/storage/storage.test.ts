import { afterEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  put: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
  list: vi.fn(),
  head: vi.fn(),
}));
vi.mock("@vercel/blob", async (original) => ({ ...(await original<object>()), ...sdk }));

import { blobDriver } from "./blob";
import { checkPhotoPath, orgPrefix, sniffImage, storage } from "./index";
import { memoryDriver } from "./memory";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

async function text(stream: ReadableStream<Uint8Array>): Promise<string> {
  return new Response(stream).text();
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("storage()", () => {
  it("uses STORAGE_DRIVER, else Blob on Vercel and memory elsewhere", () => {
    vi.stubEnv("STORAGE_DRIVER", "memory");
    expect(storage().name).toBe("memory");
    vi.stubEnv("STORAGE_DRIVER", "blob");
    expect(storage().name).toBe("blob");
    vi.stubEnv("STORAGE_DRIVER", undefined);
    vi.stubEnv("VERCEL", "1");
    expect(storage().name).toBe("blob");
    vi.stubEnv("VERCEL", undefined);
    expect(storage().name).toBe("memory");
    vi.stubEnv("STORAGE_DRIVER", "disk");
    expect(() => storage()).toThrow(/disk/);
  });
});

describe("paths and images", () => {
  it("puts photos under the org's prefix, a new name each time, with the image's extension", () => {
    const a = checkPhotoPath("org1", "check1", "item1", "image/jpeg");
    const b = checkPhotoPath("org1", "check1", "item1", "image/png");
    expect(a).toMatch(/^org\/org1\/checks\/check1\/item1-[0-9a-f]{16}\.jpg$/);
    expect(b.endsWith(".png")).toBe(true);
    expect(a.startsWith(orgPrefix("org1"))).toBe(true);
    expect(checkPhotoPath("org1", "check1", "item1", "image/jpeg")).not.toBe(a);
  });

  it("knows JPEG, PNG and WebP by their bytes and nothing else", () => {
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(WEBP)).toBe("image/webp");
    expect(sniffImage(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniffImage(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
    expect(sniffImage(new Uint8Array())).toBeNull();
  });
});

describe("memory driver", () => {
  it("stores, reads, deletes and deletes by prefix", async () => {
    const prefix = `org/mem-${Date.now()}/`;
    await memoryDriver.put(`${prefix}a.jpg`, new TextEncoder().encode("one"), "image/jpeg");
    await memoryDriver.put(`${prefix}b.jpg`, new TextEncoder().encode("two"), "image/jpeg");
    await memoryDriver.put("org/other/c.jpg", new TextEncoder().encode("three"), "image/jpeg");

    const file = await memoryDriver.get(`${prefix}a.jpg`);
    expect(file!.contentType).toBe("image/jpeg");
    expect(await text(file!.body)).toBe("one");
    expect(await memoryDriver.exists(`${prefix}b.jpg`)).toBe(true);

    await memoryDriver.delete([`${prefix}a.jpg`, `${prefix}missing.jpg`]);
    expect(await memoryDriver.get(`${prefix}a.jpg`)).toBeNull();
    expect(await memoryDriver.deletePrefix(prefix)).toBe(1);
    expect(await memoryDriver.exists("org/other/c.jpg")).toBe(true);
    await memoryDriver.delete(["org/other/c.jpg"]);
  });
});

describe("blob driver", () => {
  it("writes and reads private blobs at the exact path", async () => {
    sdk.put.mockResolvedValue({});
    await blobDriver.put("org/o/a.jpg", JPEG, "image/jpeg");
    expect(sdk.put).toHaveBeenCalledWith("org/o/a.jpg", expect.any(Buffer), {
      access: "private",
      contentType: "image/jpeg",
      addRandomSuffix: false,
      allowOverwrite: true,
    });

    sdk.get.mockResolvedValueOnce({ statusCode: 200, stream: new Response("x").body, blob: { contentType: "image/jpeg" } });
    const file = await blobDriver.get("org/o/a.jpg");
    expect(sdk.get).toHaveBeenCalledWith("org/o/a.jpg", { access: "private" });
    expect(await text(file!.body)).toBe("x");
    sdk.get.mockResolvedValueOnce(null);
    expect(await blobDriver.get("org/o/missing.jpg")).toBeNull();
  });

  it("deletes a prefix page by page", async () => {
    sdk.list
      .mockResolvedValueOnce({ blobs: [{ pathname: "org/o/1" }, { pathname: "org/o/2" }], hasMore: true, cursor: "c1" })
      .mockResolvedValueOnce({ blobs: [{ pathname: "org/o/3" }], hasMore: false });
    expect(await blobDriver.deletePrefix("org/o/")).toBe(3);
    expect(sdk.list).toHaveBeenNthCalledWith(2, { prefix: "org/o/", cursor: "c1", limit: 1000 });
    expect(sdk.del).toHaveBeenCalledWith(["org/o/1", "org/o/2"]);
    expect(sdk.del).toHaveBeenCalledWith(["org/o/3"]);
  });

  it("says whether a file exists from head()", async () => {
    const { BlobNotFoundError } = await vi.importActual<typeof import("@vercel/blob")>("@vercel/blob");
    sdk.head.mockResolvedValueOnce({});
    expect(await blobDriver.exists("seed/a.jpg")).toBe(true);
    sdk.head.mockRejectedValueOnce(new BlobNotFoundError());
    expect(await blobDriver.exists("seed/b.jpg")).toBe(false);
  });
});
