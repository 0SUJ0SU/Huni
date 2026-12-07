import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./better-auth", () => ({ auth: {}, ensureAuthReady: async () => {} }));

const { originFrom } = await import("./call-auth");

describe("originFrom", () => {
  it("uses the forwarded host and proto on Vercel", () => {
    const h = new Headers({ host: "internal", "x-forwarded-host": "huni-git-x.vercel.app", "x-forwarded-proto": "https" });
    expect(originFrom(h)).toBe("https://huni-git-x.vercel.app");
  });

  it("uses http on localhost and https elsewhere", () => {
    expect(originFrom(new Headers({ host: "localhost:3000" }))).toBe("http://localhost:3000");
    expect(originFrom(new Headers({ host: "huni.app" }))).toBe("https://huni.app");
  });
});
