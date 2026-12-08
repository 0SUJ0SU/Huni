import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
  session: null as null | { user: { locale?: string } },
  sessionError: undefined as Error | undefined,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "NEXT_LOCALE" && state.cookie ? { value: state.cookie } : undefined) }),
}));
vi.mock("@/server/auth/current-session", () => ({
  currentSession: async () => {
    if (state.sessionError) throw state.sessionError;
    return state.session;
  },
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const { resolveLocale } = await import("./locale");

beforeEach(() => {
  state.cookie = undefined;
  state.session = null;
  state.sessionError = undefined;
});
afterEach(() => vi.unstubAllEnvs());

describe("resolveLocale", () => {
  it("is always English while FEATURE_INDONESIAN is off", async () => {
    vi.stubEnv("FEATURE_INDONESIAN", "");
    state.cookie = "id";
    state.session = { user: { locale: "id" } };
    expect(await resolveLocale()).toBe("en");
  });

  describe("with FEATURE_INDONESIAN on", () => {
    beforeEach(() => vi.stubEnv("FEATURE_INDONESIAN", "1"));

    it("uses the user's locale when signed in, over the cookie", async () => {
      state.cookie = "en";
      state.session = { user: { locale: "id" } };
      expect(await resolveLocale()).toBe("id");
    });

    it("uses the cookie when signed out", async () => {
      state.cookie = "id";
      expect(await resolveLocale()).toBe("id");
    });

    it("falls back to English for an unknown cookie or none", async () => {
      state.cookie = "fr";
      expect(await resolveLocale()).toBe("en");
      state.cookie = undefined;
      expect(await resolveLocale()).toBe("en");
    });

    it("falls back to the cookie when the session can't be read", async () => {
      state.cookie = "id";
      state.sessionError = new Error("database down");
      expect(await resolveLocale()).toBe("id");
    });
  });
});
