import { describe, expect, it } from "vitest";
import { checkEmail, checkNewPassword, normalizeEmail } from "./form-input";

describe("auth form input", () => {
  it("trims and lower-cases email", () => {
    expect(normalizeEmail("  Sari.Wulandari@Gmail.COM ")).toBe("sari.wulandari@gmail.com");
    expect(normalizeEmail(null)).toBe("");
  });

  it("checks email", () => {
    expect(checkEmail("")).toBe("required");
    expect(checkEmail("sari")).toBe("invalid");
    expect(checkEmail("sari@gmail.com")).toBeNull();
  });

  it("checks a new password: 8 to 128 characters", () => {
    expect(checkNewPassword("")).toBe("required");
    expect(checkNewPassword("1234567")).toBe("short");
    expect(checkNewPassword("12345678")).toBeNull();
    expect(checkNewPassword("x".repeat(129))).toBe("long");
  });
});
