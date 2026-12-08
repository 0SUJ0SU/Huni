import { describe, expect, it } from "vitest";
import { adminDatabaseUrl, appDatabaseUrl, composeAppUrl } from "./env";

const owner = "postgresql://neondb_owner:ownerpw@ep-x-123.region.aws.neon.tech/neondb?sslmode=require&channel_binding=require";

describe("database URLs", () => {
  it("composes the app URL from the owner URL's host with app_user's credentials", () => {
    const url = new URL(composeAppUrl(owner, "s3cret/+="));
    expect(url.username).toBe("app_user");
    expect(decodeURIComponent(url.password)).toBe("s3cret/+=");
    expect(url.hostname).toBe("ep-x-123.region.aws.neon.tech");
    expect(url.pathname).toBe("/neondb");
    expect(url.searchParams.get("sslmode")).toBe("require");
  });

  it("prefers an explicit DATABASE_URL_APP", () => {
    expect(appDatabaseUrl({ DATABASE_URL_APP: "postgresql://app_user:x@h/db", DATABASE_URL_ADMIN: owner })).toBe(
      "postgresql://app_user:x@h/db",
    );
  });

  it("composes DATABASE_URL_APP for previews from the integration's owner URL", () => {
    const url = new URL(appDatabaseUrl({ DATABASE_URL_UNPOOLED: owner, APP_DB_PASSWORD: "pw" }));
    expect(url.username).toBe("app_user");
    expect(url.hostname).toBe("ep-x-123.region.aws.neon.tech");
  });

  it("uses DATABASE_URL_ADMIN before the integration's variables", () => {
    expect(adminDatabaseUrl({ DATABASE_URL_ADMIN: "a", DATABASE_URL_UNPOOLED: "b", DATABASE_URL: "c" })).toBe("a");
    expect(adminDatabaseUrl({ DATABASE_URL_UNPOOLED: "b", DATABASE_URL: "c" })).toBe("b");
  });

  it("throws when nothing is configured", () => {
    expect(() => adminDatabaseUrl({})).toThrow(/DATABASE_URL_ADMIN/);
    expect(() => appDatabaseUrl({ DATABASE_URL_ADMIN: owner })).toThrow(/APP_DB_PASSWORD/);
  });
});
