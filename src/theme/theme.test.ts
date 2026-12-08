import { describe, expect, it } from "vitest";
import { parseTheme, serverTheme, THEME_SCRIPT } from "./theme";

describe("parseTheme", () => {
  it.each(["system", "light", "dark"])("keeps %s", (value) => expect(parseTheme(value)).toBe(value));
  it.each([undefined, null, "", "blue", 1])("falls back to system for %s", (value) => expect(parseTheme(value)).toBe("system"));
});

describe("serverTheme", () => {
  it("pins light and dark, and starts system as light for the script to correct", () => {
    expect(serverTheme("dark")).toBe("dark");
    expect(serverTheme("light")).toBe("light");
    expect(serverTheme("system")).toBe("light");
  });
});

/** Runs the inline script against a fake <html> and media query. */
function runScript(pref: string, prefersDark: boolean) {
  const dataset: Record<string, string> = { themePref: pref, theme: serverTheme(parseTheme(pref)) };
  let listener: (() => void) | undefined;
  const media = {
    matches: prefersDark,
    addEventListener: (_: string, fn: () => void) => (listener = fn),
  };
  new Function("document", "matchMedia", THEME_SCRIPT)({ documentElement: { dataset } }, () => media);
  return {
    dataset,
    systemChanges(dark: boolean) {
      media.matches = dark;
      listener?.();
    },
  };
}

describe("theme script", () => {
  it("resolves system from the media query before paint", () => {
    expect(runScript("system", true).dataset.theme).toBe("dark");
    expect(runScript("system", false).dataset.theme).toBe("light");
  });

  it("follows system changes while the preference is system", () => {
    const page = runScript("system", false);
    page.systemChanges(true);
    expect(page.dataset.theme).toBe("dark");
    page.systemChanges(false);
    expect(page.dataset.theme).toBe("light");
  });

  it("leaves a pinned theme alone", () => {
    const page = runScript("light", true);
    expect(page.dataset.theme).toBe("light");
    page.systemChanges(true);
    expect(page.dataset.theme).toBe("light");
  });

  it("starts following the system once the preference changes to system", () => {
    const page = runScript("dark", false);
    page.dataset.themePref = "system";
    page.systemChanges(false);
    expect(page.dataset.theme).toBe("light");
  });
});
