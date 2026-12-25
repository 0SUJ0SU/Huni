import { describe, expect, it } from "vitest";
import { JOIN_COOKIE_LIFETIME_MS, joinCookie, joinCookieValue, readJoinCookie } from "./join-cookie";

const secret = "test-secret-test-secret-test-secret";
const now = new Date("2026-12-25T02:00:00Z");
const CODE = "MLT-7B4K2Q";

describe("the join cookie", () => {
  it("reads back the code until a code could no longer work", () => {
    const { value } = joinCookie(CODE, now, secret);
    expect(readJoinCookie(value, now, secret)).toBe(CODE);
    expect(readJoinCookie(value, new Date(now.getTime() + JOIN_COOKIE_LIFETIME_MS - 1), secret)).toBe(CODE);
    expect(readJoinCookie(value, new Date(now.getTime() + JOIN_COOKIE_LIFETIME_MS), secret)).toBeNull();
  });

  it("refuses a changed code, date or signature, another secret, or junk", () => {
    const value = joinCookieValue(CODE, new Date(now.getTime() + 1000), secret);
    const [code, expires, signature] = value.split(".") as [string, string, string];
    expect(readJoinCookie(`MLT-7B4K2X.${expires}.${signature}`, now, secret)).toBeNull();
    expect(readJoinCookie(`${code}.${Number(expires) + 1}.${signature}`, now, secret)).toBeNull();
    expect(readJoinCookie(`${code}.${expires}.${signature.slice(1)}x`, now, secret)).toBeNull();
    expect(readJoinCookie(value, now, "another-secret-another-secret")).toBeNull();
    expect(readJoinCookie("nonsense", now, secret)).toBeNull();
    expect(readJoinCookie("a.b.c.d", now, secret)).toBeNull();
    expect(readJoinCookie(undefined, now, secret)).toBeNull();
  });
});
