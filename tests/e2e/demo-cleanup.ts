import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import type { Page } from "@playwright/test";
import { and, eq, inArray } from "drizzle-orm";
import { closeAdminPool, getAdminDb } from "../../src/server/db/admin-client";
import { member, organization, user } from "../../src/server/db/schema/auth";
import { notDevBranch } from "../setup/dev-branch";
import { demoOrgOf } from "./demo-db";

/**
 * Deletes the demos a local Playwright run made, once it ends. Left alone they
 * live for 24 hours on dev, and a few runs reach the 300 demo cap, there and
 * in CI's copies of dev. CI's own branches are deleted whole, so it's skipped
 * there.
 */
const FOLDER = "test-results";
/** E2E_RUN is set in playwright.config.ts, so two runs at once keep their own lists. */
const listFile = () => `${FOLDER}/demos-${process.env.E2E_RUN}.txt`;

/** Notes the org of every demo this page's browser is given. Called from ownIp(), which every test that opens a demo uses. */
export function noteDemos(page: Page): void {
  if (process.env.CI) return;
  page.context().on("response", (response) => {
    if (response.request().method() !== "POST") return;
    void response
      .headerValues("set-cookie")
      .then((cookies) => {
        const value = cookies.flatMap((c) => c.split("\n")).find((c) => /^huni_demo=[^;]/.test(c));
        if (!value) return;
        mkdirSync(FOLDER, { recursive: true });
        appendFileSync(listFile(), `${demoOrgOf(decodeURIComponent(value.slice("huni_demo=".length)))}\n`);
      })
      // The page closed first. That demo is left to expire.
      .catch(() => undefined);
  });
}

/** Deletes these demo orgs and their demo users. Refuses any database but dev, and skips an org that isn't a demo. */
export async function deleteTestDemos(orgIds: string[]): Promise<number> {
  const refused = await notDevBranch();
  if (refused) throw new Error(`Test demos not deleted: ${refused}.`);
  return getAdminDb().transaction(async (tx) => {
    const orgs = (
      await tx
        .select({ id: organization.id })
        .from(organization)
        .where(and(inArray(organization.id, orgIds), eq(organization.isDemo, true)))
    ).map((o) => o.id);
    if (!orgs.length) return 0;
    const users = await tx
      .selectDistinct({ id: user.id })
      .from(member)
      .innerJoin(user, eq(user.id, member.userId))
      .where(and(inArray(member.organizationId, orgs), eq(user.isDemo, true)));
    await tx.delete(organization).where(and(inArray(organization.id, orgs), eq(organization.isDemo, true)));
    if (users.length) {
      const ids = users.map((u) => u.id);
      await tx.delete(user).where(and(inArray(user.id, ids), eq(user.isDemo, true)));
    }
    return orgs.length;
  });
}

/** Playwright's global teardown. A failure here only leaves demos behind, so it never fails the run. */
export default async function deleteNotedDemos(): Promise<void> {
  const file = listFile();
  if (process.env.CI || !existsSync(file)) return;
  const orgIds = [...new Set(readFileSync(file, "utf8").split("\n").filter(Boolean))];
  try {
    console.log(`Deleted ${await deleteTestDemos(orgIds)} demos this run made on dev.`);
    rmSync(file);
  } catch (error) {
    console.warn(error instanceof Error ? error.message : error);
  } finally {
    await closeAdminPool();
  }
}
