import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Local runs read .env.local; CI sets the variables directly. Variables already
// in the environment win, and test workers inherit them.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` throws outside a React Server bundle; tests run in plain Node.
      "server-only": fileURLToPath(new URL("./tests/setup/empty.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Tests never report to Sentry, even with a DSN in .env.local.
    env: { NEXT_PUBLIC_SENTRY_DSN: "" },
    setupFiles: ["tests/setup/safety.ts"],
    globalSetup: ["tests/setup/warm-db.ts"],
  },
});
