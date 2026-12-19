import { describe, expect, it } from "vitest";
import { ruleIds } from "./lint-helper";

const RULE = "no-restricted-imports";

describe("Vercel Blob import guard", () => {
  it.each([
    ["src/app/api/checks/items/[itemId]/photo/route.ts", `import { put } from "@vercel/blob";`],
    ["src/server/checks/photos.ts", `import { get } from "@vercel/blob";`],
    ["src/components/upload.tsx", `import { upload } from "@vercel/blob/client";`],
    ["src/server/demo/cleanup.ts", `export { del } from "@vercel/blob";`],
  ])("fails when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).toContain(RULE);
  });

  it.each([
    ["src/server/storage/blob.ts", `import { put } from "@vercel/blob";`],
    ["src/server/checks/photos.ts", `import { storage } from "@/server/storage";`],
  ])("passes when %s imports %s", async (file, code) => {
    expect(await ruleIds(file, code)).not.toContain(RULE);
  });
});
