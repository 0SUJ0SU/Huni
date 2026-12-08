import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

afterEach(() => vi.unstubAllEnvs());

const url = "http://localhost:3000/api/dev/sentry-test";
const withBearer = (token: string) => new Request(url, { headers: { authorization: `Bearer ${token}` } });

describe("Sentry test route", () => {
  it("throws in local dev without a secret", () => {
    vi.stubEnv("VERCEL_ENV", undefined);
    vi.stubEnv("CRON_SECRET", "");
    expect(() => GET(new Request(url))).toThrow("Sentry test error from development");
  });

  describe.each(["preview", "production"])("in %s", (vercelEnv) => {
    it("is a 404 without the cron secret or with a wrong one", () => {
      vi.stubEnv("VERCEL_ENV", vercelEnv);
      vi.stubEnv("CRON_SECRET", "s3cret-value");
      expect(GET(new Request(url)).status).toBe(404);
      expect(GET(withBearer("wrong")).status).toBe(404);
    });

    it("is a 404 when no cron secret is configured", () => {
      vi.stubEnv("VERCEL_ENV", vercelEnv);
      vi.stubEnv("CRON_SECRET", "");
      expect(GET(withBearer("")).status).toBe(404);
    });

    it("throws with the cron secret", () => {
      vi.stubEnv("VERCEL_ENV", vercelEnv);
      vi.stubEnv("CRON_SECRET", "s3cret-value");
      expect(() => GET(withBearer("s3cret-value"))).toThrow(`Sentry test error from ${vercelEnv}`);
    });
  });
});
