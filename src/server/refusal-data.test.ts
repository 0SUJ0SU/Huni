import { redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotAllowed, NotFound, Refused } from "./errors";
import { refusalData } from "./refusal-data";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureException }));

beforeEach(() => captureException.mockClear());

describe("refusalData()", () => {
  it("passes a refusal's code and params on", () => {
    expect(refusalData(new Refused("kos-has-tenants", { count: 3 }), "kos")).toEqual({ code: "kos-has-tenants", params: { count: 3 } });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("gives a stale page the general message without reporting it", () => {
    expect(refusalData(new NotFound("kos"), "kos")).toEqual({ code: "generic", params: {} });
    expect(refusalData(new NotAllowed("kos.update"), "kos")).toEqual({ code: "generic", params: {} });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("reports anything else and shows the general message", () => {
    const bug = new Error("constraint");
    expect(refusalData(bug, "kos")).toEqual({ code: "generic", params: {} });
    expect(captureException).toHaveBeenCalledWith(bug, { tags: { area: "kos" } });
  });

  it("lets Next's redirect through", () => {
    let signal: unknown;
    try {
      redirect("/owner/kos");
    } catch (error) {
      signal = error;
    }
    expect(() => refusalData(signal, "kos")).toThrow(signal as Error);
  });
});
