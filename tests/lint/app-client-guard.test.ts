import { describe, expect, it } from "vitest";
import { ruleIds } from "./lint-helper";

const RULE = "no-restricted-imports";

describe("app DB client import guard", () => {
  it.each([
    ["src/app/page.tsx", `import { appPool } from "@/server/db/app-client";`],
    ["src/server/permissions/can.ts", `import { appPool } from "../db/app-client";`],
    ["src/server/db/admin-client.ts", `import { appPool } from "./app-client";`],
    ["src/server/auth/session.ts", `import { appPool } from "@/server/db/app-client";`],
    ["src/server/demo/clone.ts", `export { appPool } from "@/server/db/app-client";`],
  ])("fails when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).toContain(RULE);
  });

  it.each([
    ["src/server/db/with-org.ts", `import { appPool } from "./app-client";`],
    ["src/server/auth/better-auth.ts", `import { appDb } from "@/server/db/app-client";`],
  ])("passes when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).not.toContain(RULE);
  });
});
