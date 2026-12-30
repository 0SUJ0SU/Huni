import { describe, expect, it, vi } from "vitest";
import { notDevBranch } from "./dev-branch";

const branches = [
  { id: "br-main", name: "main", default: true },
  { id: "br-dev", name: "dev" },
  { id: "br-preview", name: "preview/phase-1" },
  { id: "br-ci", name: "ci/1-unit" },
];
const endpoints = branches.map((b) => ({ host: `ep-${b.id}.neon.tech`, branch_id: b.id }));
const neon = (status = 200) =>
  vi.fn(async (url: string | URL | Request) => Response.json(String(url).endsWith("/endpoints") ? { endpoints } : { branches }, { status })) as unknown as typeof fetch;

const url = (host: string) => `postgresql://neondb_owner:secret@${host}/neondb`;
const env = (branch: string) => ({ NEON_API_KEY: "key", NEON_PROJECT_ID: "project", DATABASE_URL_ADMIN: url(`ep-br-${branch}.neon.tech`) });

describe("notDevBranch()", () => {
  it("lets only the dev branch through, by its pooled host too", async () => {
    expect(await notDevBranch(env("dev"), neon())).toBeNull();
    expect(await notDevBranch({ ...env("dev"), DATABASE_URL_ADMIN: url("ep-br-dev-pooler.neon.tech") }, neon())).toBeNull();
  });

  it.each([
    ["main", "main"],
    ["preview", "preview/phase-1"],
    ["ci", "ci/1-unit"],
  ])("refuses %s", async (branch, name) => {
    expect(await notDevBranch(env(branch), neon())).toBe(`the database is the ${name} branch`);
  });

  it("checks the URL the admin client falls back to", async () => {
    const { DATABASE_URL_ADMIN, ...rest } = env("preview");
    expect(await notDevBranch({ ...rest, DATABASE_URL_UNPOOLED: DATABASE_URL_ADMIN }, neon())).toContain("preview/phase-1");
  });

  it("refuses on Vercel, without a key, for an unknown host, and when Neon doesn't answer", async () => {
    expect(await notDevBranch({ ...env("dev"), VERCEL: "1" }, neon())).toContain("Vercel");
    expect(await notDevBranch({ ...env("dev"), NEON_API_KEY: undefined }, neon())).toContain("NEON_API_KEY");
    expect(await notDevBranch(env("elsewhere"), neon())).toContain("isn't in this Neon project");
    expect(await notDevBranch(env("dev"), neon(500))).toContain("Neon answered 500");
    expect(await notDevBranch({ NEON_API_KEY: "key", NEON_PROJECT_ID: "project" }, neon())).toContain("couldn't be checked");
  });
});
