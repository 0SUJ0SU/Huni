import { describe, expect, it } from "vitest";
import { signDemoCookie } from "../../../tests/e2e/demo-db";
import { DEMO_COOKIE, demoCookie, demoCookieFromHeaders, demoCookieValue, readDemoCookie } from "./cookie";

const SECRET = "test-secret-for-demo-cookies-0123456789";
const now = new Date("2026-12-06T05:00:00Z");
const later = new Date("2026-12-07T05:00:00Z");
const orgA = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const orgB = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";

describe("demo cookie", () => {
  const value = demoCookieValue(orgA, later, SECRET);

  it("round-trips the org id and expiry", () => {
    expect(readDemoCookie(value, now, SECRET)).toEqual({ status: "valid", orgId: orgA, expiresAt: later });
  });

  it("rejects another org id under the same signature (tampered to point at another demo or a real org)", () => {
    const [, exp, sig] = value.split(".");
    expect(readDemoCookie(`${orgB}.${exp}.${sig}`, now, SECRET)).toEqual({ status: "invalid" });
  });

  it("rejects a pushed-back expiry", () => {
    const [org, , sig] = value.split(".");
    const extended = String(later.getTime() + 7 * 24 * 3600 * 1000);
    expect(readDemoCookie(`${org}.${extended}.${sig}`, now, SECRET)).toEqual({ status: "invalid" });
  });

  it("rejects an edited signature and one made with another secret", () => {
    expect(readDemoCookie(`${value.slice(0, -2)}xx`, now, SECRET)).toEqual({ status: "invalid" });
    expect(readDemoCookie(demoCookieValue(orgA, later, "another-secret"), now, SECRET)).toEqual({ status: "invalid" });
  });

  it("reports an expired cookie with its org, so the caller can say the demo ended", () => {
    expect(readDemoCookie(value, later, SECRET)).toEqual({ status: "expired", orgId: orgA });
  });

  it.each(["", "garbage", "a.b", "a.b.c.d", `${orgA}.notanumber.sig`, `bad id!.${later.getTime()}.sig`])(
    "treats %j as missing or invalid",
    (raw) => {
      expect(["missing", "invalid"]).toContain(readDemoCookie(raw, now, SECRET).status);
    },
  );

  it("is httpOnly, lax, site-wide and expires with the demo", () => {
    expect(demoCookie(orgA, later, SECRET)).toMatchObject({
      name: DEMO_COOKIE,
      expires: later,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
  });

  it("is read from a Cookie header among others", () => {
    const headers = new Headers({ cookie: `theme=dark; ${DEMO_COOKIE}=${encodeURIComponent(value)}; other=1` });
    expect(demoCookieFromHeaders(headers)).toBe(value);
    expect(demoCookieFromHeaders(new Headers({ cookie: "theme=dark" }))).toBeUndefined();
    expect(demoCookieFromHeaders(new Headers())).toBeUndefined();
  });
});

describe("the e2e tests' copy of the signing", () => {
  it("signs exactly as the app does", () => {
    const expiresAt = new Date("2026-12-09T00:00:00Z");
    expect(signDemoCookie("Org123", expiresAt, "a-secret")).toBe(demoCookieValue("Org123", expiresAt, "a-secret"));
  });
});
