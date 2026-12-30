import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Some demo tests sign cookies and change the database, as Vitest does; CI sets the env itself.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// Names the list of demos this run makes. Workers inherit it.
process.env.E2E_RUN ??= String(process.pid);

const port = Number(process.env.PORT ?? 3000);
const baseURL = `http://localhost:${port}`;
/** A second server with the live demo cap at 0, for the cap error row (tests/e2e/demo.spec.ts uses the same port). */
const capPort = port + 1;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/setup/e2e.ts",
  globalTeardown: "./tests/e2e/demo-cleanup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // CI runs far from Neon in Singapore, so pages that read the database take
  // seconds longer there than in production; locally the defaults are plenty.
  timeout: process.env.CI ? 60_000 : 30_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Pixel 7"] } }],
  // Both run the production build; run `pnpm build` first.
  webServer: [
    { command: `pnpm start --port ${port}`, url: baseURL, env: { FEATURE_JOIN: "1" }, reuseExistingServer: !process.env.CI, timeout: 60_000 },
    {
      command: `pnpm start --port ${capPort}`,
      url: `http://localhost:${capPort}`,
      env: { DEMO_MAX_LIVE_DEMOS: "0", BETTER_AUTH_URL: `http://localhost:${capPort}`, FEATURE_JOIN: "1" },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
