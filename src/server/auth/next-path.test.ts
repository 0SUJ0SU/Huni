import { describe, expect, it } from "vitest";
import { cleanNextPath, nextWithin, withNext } from "./next-path";

describe("cleanNextPath", () => {
  it("keeps role paths with their query", () => {
    expect(cleanNextPath("/owner")).toBe("/owner");
    expect(cleanNextPath("/owner/rooms")).toBe("/owner/rooms");
    expect(cleanNextPath("/tenant/inbox?tab=updates")).toBe("/tenant/inbox?tab=updates");
    expect(cleanNextPath("/caretaker?x=1")).toBe("/caretaker?x=1");
  });

  it("drops anything that isn't a role path", () => {
    for (const value of ["/", "/sign-in", "/start/kos", "/choose-place", "/ownerx", "/owners/rooms", "owner", "", undefined, null, 42]) {
      expect(cleanNextPath(value)).toBeNull();
    }
  });

  it("drops anything that could leave the site", () => {
    for (const value of ["//evil.example", "https://evil.example/owner", "/owner//evil.example", "/owner/\\evil.example", "/owner/\nx", "/owner/\u0000", "/owner#x"]) {
      expect(cleanNextPath(value), JSON.stringify(value)).toBeNull();
    }
  });

  it("keeps percent-encoding as plain text, which a redirect sends on unchanged", () => {
    expect(cleanNextPath("/owner/%0d")).toBe("/owner/%0d");
  });

  it("drops very long paths", () => {
    expect(cleanNextPath(`/owner/${"a".repeat(600)}`)).toBeNull();
  });
});

describe("nextWithin", () => {
  it("opens a path under the role home the person landed on", () => {
    expect(nextWithin("/owner/rooms", "/owner")).toBe("/owner/rooms");
    expect(nextWithin("/owner", "/owner")).toBe("/owner");
    expect(nextWithin("/owner?kos=all", "/owner")).toBe("/owner?kos=all");
  });

  it("ignores another role's path", () => {
    expect(nextWithin("/owner/rooms", "/caretaker")).toBeNull();
    expect(nextWithin("/tenant/bills", "/owner")).toBeNull();
  });

  it("ignores it when the person lands on setup, the chooser or onboarding", () => {
    expect(nextWithin("/owner/rooms", "/start/kos")).toBeNull();
    expect(nextWithin("/owner/rooms", "/choose-place")).toBeNull();
    expect(nextWithin("/owner/rooms", "/start")).toBeNull();
  });
});

describe("withNext", () => {
  it("adds a clean next, encoded", () => {
    expect(withNext("/sign-in", "/tenant/inbox?tab=updates")).toBe("/sign-in?next=%2Ftenant%2Finbox%3Ftab%3Dupdates");
    expect(withNext("/sign-in/email?error=google", "/owner")).toBe("/sign-in/email?error=google&next=%2Fowner");
  });

  it("leaves the path alone without one", () => {
    expect(withNext("/sign-in", undefined)).toBe("/sign-in");
    expect(withNext("/sign-in", "//evil.example")).toBe("/sign-in");
  });
});
