import type { ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { scrubEvent, scrubText, sentryEnvironment, sharedSentryOptions } from "./options";

describe("sentryEnvironment", () => {
  it.each([
    ["production", "production"],
    ["preview", "preview"],
    ["development", "development"],
    [undefined, "development"],
    ["", "development"],
    ["staging", "development"],
  ])("%s → %s", (input, expected) => {
    expect(sentryEnvironment(input)).toBe(expected);
  });
});

describe("shared options", () => {
  it("sends no default personal data, samples traces at 0.1 and scrubs every event", () => {
    expect(sharedSentryOptions.sendDefaultPii).toBe(false);
    expect(sharedSentryOptions.tracesSampleRate).toBe(0.1);
    expect(sharedSentryOptions.beforeSend).toBe(scrubEvent);
  });

  it("is off without a DSN (tests, CI and local dev without one)", () => {
    expect(sharedSentryOptions.dsn).toBeUndefined();
    expect(sharedSentryOptions.enabled).toBe(false);
  });
});

describe("scrubEvent", () => {
  const event = {
    type: undefined,
    message: "Could not email sari.wulandari@example.com",
    user: { id: "user_1", email: "sari@example.com", username: "Sari Wulandari", ip_address: "10.0.0.1" },
    request: {
      method: "POST",
      url: "https://huni.app/api/auth/forget?email=sari@example.com",
      headers: { cookie: "better-auth.session_token=abc", authorization: "Bearer x" },
      cookies: { "better-auth.session_token": "abc" },
      data: { email: "sari@example.com", password: "hunter22" },
    },
    exception: { values: [{ type: "EmailSendError", value: "550 rejected for budi@example.co.id" }] },
    breadcrumbs: [
      { message: "signed in as budi@example.co.id", data: { name: "Budi Santoso", kosId: "kos_1" } },
    ],
    extra: { member: { name: "Ibu Sari", firstName: "Sari", phone: "0812", email: "x@y.id", role: "owner" } },
    contexts: {
      os: { name: "Windows", version: "11" },
      runtime: { name: "node" },
      custom: { note: "owner is sari@example.com" },
    },
    tags: { role: "owner" },
  } as unknown as ErrorEvent;

  const scrubbed = scrubEvent(event);
  const json = JSON.stringify(scrubbed);

  it("leaves no email address or name anywhere in the event", () => {
    expect(json).not.toMatch(/@example\.co/);
    expect(json).not.toMatch(/x@y\.id/);
    expect(json).not.toContain("Sari");
    expect(json).not.toContain("Budi");
    expect(json).not.toContain("hunter22");
    expect(json).not.toContain("0812");
  });

  it("drops the user and the request's headers, cookies and body", () => {
    expect(scrubbed.user).toBeUndefined();
    expect(scrubbed.request).toEqual({ method: "POST", url: "https://huni.app/api/auth/forget?email=[redacted]" });
  });

  it("keeps what's needed to debug", () => {
    expect(scrubbed.exception?.values?.[0]).toMatchObject({ type: "EmailSendError", value: "550 rejected for [redacted]" });
    expect(scrubbed.breadcrumbs?.[0]?.data).toEqual({ name: "[redacted]", kosId: "kos_1" });
    expect((scrubbed.extra as { member: { role: string } }).member.role).toBe("owner");
    expect(scrubbed.tags).toEqual({ role: "owner" });
  });

  it("keeps the SDK's own context names", () => {
    expect(scrubbed.contexts?.os).toEqual({ name: "Windows", version: "11" });
    expect(scrubbed.contexts?.runtime).toEqual({ name: "node" });
    expect(scrubbed.contexts?.custom).toEqual({ note: "owner is [redacted]" });
  });

  it("does not change the original event", () => {
    expect(event.user?.email).toBe("sari@example.com");
  });
});

describe("scrubText", () => {
  it("removes every address in a string", () => {
    expect(scrubText("a@b.co and C.D+tag@sub.example.id")).toBe("[redacted] and [redacted]");
  });

  it("removes Indonesian phone numbers however they're written", () => {
    for (const phone of ["+6281234567890", "+62 812-3456-7890", "081234567890", "0812 3456 7890", "0812.3456.789", "6281234567890"]) {
      expect(scrubText(`call ${phone} now`)).toBe("call [redacted] now");
    }
    expect(scrubText("Phone (+6281234567890) failed the check")).toBe("Phone ([redacted]) failed the check");
  });

  it("leaves ids, counts and dates alone", () => {
    const text = "occupancy 0Kx81234567890abc at 2026-12-19, 120 rooms, 1734567890123 ms, code MLT-7B4K2Q";
    expect(scrubText(text)).toBe(text);
  });
});

describe("emergency contacts and phones in event data", () => {
  it("redacts emergency contact and phone keys in every spelling", () => {
    const event = scrubEvent({
      type: undefined,
      extra: {
        profile: { phone: "+6281234567890", emergencyName: "Ibu Sri", emergency_phone: "+6281111111111", emergencyRelation: "Mother", displayName: "Rani" },
        note: "tenant's number is 081234567890",
      },
    } as ErrorEvent);
    expect(event.extra).toEqual({
      profile: { phone: "[redacted]", emergencyName: "[redacted]", emergency_phone: "[redacted]", emergencyRelation: "[redacted]", displayName: "[redacted]" },
      note: "tenant's number is [redacted]",
    });
  });
});
