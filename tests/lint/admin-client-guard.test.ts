import { describe, expect, it } from "vitest";
import { ruleIds } from "./lint-helper";

const RULE = "no-restricted-imports";

describe("admin DB client import guard", () => {
  it.each([
    ["src/app/owner/page.tsx", `import { adminDb } from "@/server/db/admin-client";`],
    ["src/server/db/with-org.ts", `import { adminDb } from "./admin-client";`],
    ["src/server/auth/better-auth.ts", `import { adminDb } from "../db/admin-client";`],
    ["src/server/permissions/require-member.ts", `import { adminDb } from "@/server/db/admin-client";`],
    ["src/app/api/auth/[...all]/route.ts", `import { adminDb } from "@/server/db/admin-client";`],
  ])("fails when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).toContain(RULE);
  });

  it.each([
    ["src/server/db/migrate/run.ts", `import { adminDb } from "../admin-client";`],
    ["src/server/demo/clone.ts", `import { adminDb } from "@/server/db/admin-client";`],
    ["src/app/api/cron/daily/route.ts", `import { adminDb } from "@/server/db/admin-client";`],
  ])("passes when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).not.toContain(RULE);
  });
});
