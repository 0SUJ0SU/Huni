import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearMailLog, firstLink, latestMailTo, readMailLog } from "./mail-log";
import { EmailSendError, isInvalidAddress, sendEmail, setEmailTransport } from "./send";
import { verifyEmail } from "./templates";
import { createEmailTransport, logTransport, transportKind } from "./transport";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sentry/nextjs")>()),
  captureException: capture,
}));

const dir = mkdtempSync(path.join(tmpdir(), "huni-mail-"));

afterEach(async () => {
  capture.mockClear();
  setEmailTransport(undefined);
  await clearMailLog(dir);
});

describe("sendEmail", () => {
  it("writes to the mail log, and tests can read the link back", async () => {
    setEmailTransport(logTransport(dir));
    const since = new Date();
    const email = verifyEmail({ name: "Ibu Sari Wulandari", url: "http://localhost:3000/api/auth/verify-email?token=abc" });
    await expect(sendEmail({ email: "Sari@Example.com" }, email)).resolves.toEqual({ status: "sent" });

    const mail = await latestMailTo("sari@example.com", { since, dir });
    expect(mail?.subject).toBe("Confirm your email for Huni");
    expect(mail?.text).toContain("Hi Ibu,");
    expect(firstLink(mail!)).toBe("http://localhost:3000/api/auth/verify-email?token=abc");
  });

  it("never sends to a demo user", async () => {
    setEmailTransport(logTransport(dir));
    await expect(sendEmail({ email: "real@example.com", isDemo: true }, { subject: "s", text: "t" })).resolves.toEqual({
      status: "skipped",
      reason: "demo-user",
    });
    expect(await readMailLog(dir)).toEqual([]);
  });

  it.each(["demo-abc@huni.invalid", "x@INVALID", "y@sub.example.invalid "])("never sends to %s", async (address) => {
    setEmailTransport(logTransport(dir));
    await expect(sendEmail({ email: address }, { subject: "s", text: "t" })).resolves.toEqual({
      status: "skipped",
      reason: "invalid-address",
    });
    expect(await readMailLog(dir)).toEqual([]);
  });

  it("wraps transport failures in EmailSendError", async () => {
    setEmailTransport({
      kind: "smtp",
      send: async () => {
        throw new Error("535 bad credentials");
      },
    });
    const error = await sendEmail({ email: "a@example.com" }, { subject: "s", text: "t" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EmailSendError);
    expect((error as EmailSendError).cause).toBeInstanceOf(Error);
  });

  it("reports a failed send to Sentry", async () => {
    setEmailTransport({
      kind: "smtp",
      send: async () => {
        throw new Error("550 mailbox unavailable");
      },
    });
    await sendEmail({ email: "a@example.com" }, { subject: "s", text: "t" }).catch(() => undefined);
    expect(capture).toHaveBeenCalledWith(expect.any(EmailSendError), {
      tags: { area: "email", transport: "smtp" },
    });
  });

  it("reports nothing when a demo user is skipped", async () => {
    await sendEmail({ email: "demo@demo.invalid", isDemo: true }, { subject: "s", text: "t" });
    expect(capture).not.toHaveBeenCalled();
  });
});

describe("transport choice", () => {
  it("uses the log transport locally and in CI, smtp on Vercel", () => {
    expect(transportKind({})).toBe("log");
    expect(transportKind({ CI: "true" })).toBe("log");
    expect(transportKind({ VERCEL_ENV: "preview" })).toBe("smtp");
    expect(transportKind({ VERCEL_ENV: "production", EMAIL_TRANSPORT: "log" })).toBe("log");
    expect(() => transportKind({ EMAIL_TRANSPORT: "sendgrid" })).toThrow(/EMAIL_TRANSPORT/);
  });

  it("refuses smtp without Gmail credentials", () => {
    expect(() => createEmailTransport({ EMAIL_TRANSPORT: "smtp" })).toThrow(/GMAIL_USER/);
  });

  it("recognises .invalid addresses", () => {
    expect(isInvalidAddress("demo-1@huni.invalid")).toBe(true);
    expect(isInvalidAddress("someone@invalid.com")).toBe(false);
  });
});
