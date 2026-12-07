import { describe, expect, it } from "vitest";
import { isGmail, type Pending, pendingCookieValue, readPending, resendWait } from "./pending-email";

const secret = "test-secret-test-secret-test-secret";
const now = Date.UTC(2026, 11, 6, 9, 0);
const pending: Pending = { kind: "verify", email: "sari@example.com", userId: "u1", sentAt: now };

describe("the pending email cookie", () => {
  it("reads back what it wrote", () => {
    expect(readPending(pendingCookieValue(pending, secret), now, secret)).toEqual(pending);
  });

  it("refuses a changed payload or signature, another secret, or junk", () => {
    const value = pendingCookieValue(pending, secret);
    const [payload, sig] = value.split(".") as [string, string];
    const forged = Buffer.from(JSON.stringify({ ...pending, email: "other@example.com" })).toString("base64url");
    expect(readPending(`${forged}.${sig}`, now, secret)).toBeNull();
    expect(readPending(`${payload}.${sig.slice(1)}x`, now, secret)).toBeNull();
    expect(readPending(value, now, "another-secret-another-secret")).toBeNull();
    expect(readPending("nonsense", now, secret)).toBeNull();
    expect(readPending(undefined, now, secret)).toBeNull();
  });

  it("expires after an hour", () => {
    const value = pendingCookieValue(pending, secret);
    expect(readPending(value, now + 59 * 60_000, secret)).not.toBeNull();
    expect(readPending(value, now + 61 * 60_000, secret)).toBeNull();
  });

  it("allows a resend once a minute", () => {
    expect(resendWait(pending, now + 18_000)).toBe(42_000);
    expect(resendWait(pending, now + 60_000)).toBe(0);
  });
});

describe("isGmail", () => {
  it("matches Gmail addresses only", () => {
    expect(isGmail("Sari.Wulandari@Gmail.com ")).toBe(true);
    expect(isGmail("x@googlemail.com")).toBe(true);
    expect(isGmail("x@gmail.co.id")).toBe(false);
    expect(isGmail("gmail.com@example.com")).toBe(false);
  });
});
