import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

// Vercel sets these; locally and in CI they're absent.
const release = process.env.VERCEL_GIT_COMMIT_SHA;
const authToken = process.env.SENTRY_AUTH_TOKEN;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Keep `next dev` and `next build` from writing extra files into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Baked into every bundle so client, server and edge report the same values.
  env: {
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: process.env.VERCEL_ENV ?? "development",
    NEXT_PUBLIC_SENTRY_RELEASE: release ?? "",
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken,
  release: { name: release, create: Boolean(release && authToken) },
  // Source maps go to Sentry during the Vercel build and are deleted after, never served.
  sourcemaps: { disable: !authToken, deleteSourcemapsAfterUpload: true },
  silent: !process.env.CI,
  telemetry: false,
});
