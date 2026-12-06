import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());

const url = "http://localhost:3000/api/dev/sentry-test";

describe("Sentry test route", () => {
  it.each(["preview", undefined])("throws in %s", (vercelEnv) => {
    vi.stubEnv("VERCEL_ENV", vercelEnv);
    expect(() => GET(new Request(url))).toThrow(/Sentry test error from (preview|development)/);
  });

  it("is a 404 in production without the cron secret", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    expect(GET(new Request(url)).status).toBe(404);
    expect(GET(new Request(url, { headers: { authorization: "Bearer wrong" } })).status).toBe(404);
  });

  it("is a 404 in production when no cron secret is configured", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CRON_SECRET", "");
    expect(GET(new Request(url, { headers: { authorization: "Bearer " } })).status).toBe(404);
  });

  it("throws in production with the cron secret", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CRON_SECRET", "s3cret-value");
    const request = new Request(url, { headers: { authorization: "Bearer s3cret-value" } });
    expect(() => GET(request)).toThrow("Sentry test error from production");
  });
});
