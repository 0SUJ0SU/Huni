import { describe, expect, it } from "vitest";
import { formatPhone } from "@/i18n/format";
import { isE164, parsePhone } from "./phone";

describe("parsePhone()", () => {
  it.each([
    ["0812 3456 7890", "+6281234567890"],
    ["081234567890", "+6281234567890"],
    ["+62 812-3456-7890", "+6281234567890"],
    ["62812.3456.7890", "+6281234567890"],
    ["(0812) 3456 7890", "+6281234567890"],
    ["  0812345678 ", "+62812345678"],
    ["0812345678901", "+62812345678901"],
    ["021 555 0123", "+62215550123"],
  ])("reads %j as %s", (input, expected) => {
    expect(parsePhone(input)).toBe(expected);
  });

  it.each([
    ["", "empty"],
    ["081234567", "9 digits with the 0"],
    ["08123456789012", "14 digits with the 0"],
    ["+6208123456789", "a 0 after +62"],
    ["0062812345678", "00 instead of +"],
    ["+65 8123 4567", "another country"],
    ["0812 3456 78a0", "a letter"],
    ["+ 62 812 3456 7890 +", "a stray plus"],
    ["812 3456 7890", "no 0 or 62"],
  ])("refuses %j (%s)", (input) => {
    expect(parsePhone(input)).toBeNull();
  });

  it("gives exactly what the database accepts", () => {
    const db = /^\+62[0-9]{9,12}$/;
    for (let digits = 8; digits <= 14; digits++) {
      const parsed = parsePhone(`08${"1".repeat(digits - 2)}`);
      expect(parsed === null ? false : db.test(parsed), `${digits} digits`).toBe(digits >= 10 && digits <= 13);
    }
  });

  it("isE164 checks the stored form", () => {
    expect(isE164("+6281234567890")).toBe(true);
    expect(isE164("081234567890")).toBe(false);
    expect(isE164(6281234567890)).toBe(false);
  });
});

describe("formatPhone()", () => {
  it.each([
    ["+6281234567890", "0812 3456 7890"],
    ["+628123456789", "0812 3456 789"],
    ["+62812345678", "0812 3456 78"],
    ["+62812345678901", "0812 3456 78901"],
    ["+62215550123", "0215 5501 23"],
  ])("shows %s as %s", (stored, shown) => {
    expect(formatPhone(stored)).toBe(shown);
  });

  it("round-trips with parsePhone", () => {
    for (const stored of ["+6281234567890", "+628123456789", "+62812345678901"]) {
      expect(parsePhone(formatPhone(stored))).toBe(stored);
    }
  });

  it("leaves anything that isn't +62 alone", () => {
    expect(formatPhone("+6581234567")).toBe("+6581234567");
    expect(formatPhone("")).toBe("");
  });
});
