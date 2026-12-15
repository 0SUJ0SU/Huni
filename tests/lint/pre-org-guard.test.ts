import { describe, expect, it } from "vitest";
import { ruleIds } from "./lint-helper";

const RULE = "no-restricted-imports";

describe("pre-org transaction import guard", () => {
  it.each([
    ["src/server/kos/kos.ts", `import { withoutOrg } from "../db/with-org";`],
    ["src/server/profiles/sync-name.ts", `import { setOrgContext } from "@/server/db/with-org";`],
    ["src/app/(app)/shell-actions.ts", `import { withOrg, withoutOrg } from "@/server/db/with-org";`],
    ["src/server/auth/session.ts", `import { setOrgContext, withOrg } from "../db/with-org";`],
    ["src/server/rooms/rooms.ts", `export { setOrgContext } from "../db/with-org";`],
  ])("fails when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).toContain(RULE);
  });

  it.each([
    ["src/server/invites/redeem.ts", `import { setOrgContext, withoutOrg } from "../db/with-org";`],
    ["src/server/invites/functions.ts", `import { withoutOrg } from "@/server/db/with-org";`],
    ["src/server/invites/functions.test.ts", `import { withoutOrg } from "../db/with-org";`],
    // withOrg() itself stays open to all server code.
    ["src/server/kos/kos.ts", `import { type OrgTx, withOrg } from "../db/with-org";`],
  ])("passes when %s imports it", async (file, code) => {
    expect(await ruleIds(file, code)).not.toContain(RULE);
  });
});
