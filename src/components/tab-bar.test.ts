import { describe, expect, it } from "vitest";
import { isTabActive, type Tab } from "./tab-bar";

const tab = (href: string): Tab => ({ href, label: href, icon: null });
const home = "/owner";

describe("isTabActive", () => {
  it("marks the home tab only on its own path", () => {
    expect(isTabActive("/owner", tab("/owner"), home)).toBe(true);
    expect(isTabActive("/owner/bills", tab("/owner"), home)).toBe(false);
  });

  it("marks a tab on its path and anything under it", () => {
    expect(isTabActive("/owner/bills", tab("/owner/bills"), home)).toBe(true);
    expect(isTabActive("/owner/bills/123", tab("/owner/bills"), home)).toBe(true);
  });

  it("doesn't match a path that only starts with the same letters", () => {
    expect(isTabActive("/owner/billsarchive", tab("/owner/bills"), home)).toBe(false);
  });
});
