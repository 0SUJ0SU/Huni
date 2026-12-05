import { describe, expect, it } from "vitest";
import { ruleIds } from "./lint-helper";

const RULE = "no-restricted-imports";

describe("Better Auth table schema import guard", () => {
  it.each([
    ["src/app/tenant/page.tsx", `import { user } from "@/server/db/schema/auth";`],
    ["src/server/permissions/can.ts", `import { member } from "../db/schema/auth";`],
    ["src/server/db/with-org.ts", `import { member } from "./schema/auth";`],
    ["src/app/api/cron/daily/route.ts", `import { organization } from "@/server/db/schema/auth";`],
  ])("fails when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).toContain(RULE);
  });

  it.each([
    ["src/server/auth/better-auth.ts", `import * as authSchema from "@/server/db/schema/auth";`],
    ["src/server/auth/session.ts", `import { member } from "@/server/db/schema/auth";`],
    ["src/server/db/schema/huni.ts", `import { organization } from "./auth";`],
    ["src/server/demo/cleanup.ts", `import { user } from "@/server/db/schema/auth";`],
  ])("passes when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).not.toContain(RULE);
  });
});
