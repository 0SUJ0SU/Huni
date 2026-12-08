import { afterEach, describe, expect, it, vi } from "vitest";

const capture = vi.hoisted(() => vi.fn());
const checkAppRole = vi.hoisted(() => vi.fn());

vi.mock("@sentry/nextjs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sentry/nextjs")>()),
  captureException: capture,
}));
vi.mock("./boot-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./boot-guard")>()),
  checkAppRole,
}));

const { ensureSafeAppRole } = await import("./app-client");

afterEach(() => {
  capture.mockClear();
  checkAppRole.mockReset();
});

describe("ensureSafeAppRole", () => {
  it("reports a failed boot guard to Sentry as fatal, then rethrows", async () => {
    const unsafe = new Error("connected as the branch owner");
    checkAppRole.mockRejectedValueOnce(unsafe);

    await expect(ensureSafeAppRole()).rejects.toBe(unsafe);
    expect(capture).toHaveBeenCalledWith(unsafe, { tags: { area: "boot-guard" }, level: "fatal" });
  });

  it("checks again on the next call after a failure, and only once after a pass", async () => {
    checkAppRole.mockResolvedValue(undefined);
    await ensureSafeAppRole();
    await ensureSafeAppRole();
    expect(checkAppRole).toHaveBeenCalledTimes(1);
    expect(capture).not.toHaveBeenCalled();
  });
});
