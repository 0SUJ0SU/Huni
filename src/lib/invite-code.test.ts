import { describe, expect, it } from "vitest";
import { INVITE_CODE_PATTERN } from "@/server/db/schema/huni";
import { formatInviteCodeInput, INVITE_CODE_ALPHABET, INVITE_CODE_REGEX, inviteCodeIn, isInviteCode, normalizeInviteCode } from "./invite-code";

describe("invite code text", () => {
  it("has the 31-character alphabet and the database's pattern", () => {
    expect(INVITE_CODE_ALPHABET).toHaveLength(31);
    expect(INVITE_CODE_ALPHABET).not.toMatch(/[01ILO]/);
    expect(INVITE_CODE_REGEX.source).toBe(INVITE_CODE_PATTERN);
    for (const ch of INVITE_CODE_ALPHABET) expect(isInviteCode(`MLT-${ch.repeat(6)}`)).toBe(true);
  });

  it.each([
    ["MLT-7B4K2Q", "MLT-7B4K2Q"],
    ["mlt7b4k2q", "MLT-7B4K2Q"],
    [" mlt - 7b4 k2q ", "MLT-7B4K2Q"],
    ["MLT--7B4K2Q", "MLT-7B4K2Q"],
    ["mlt7b4k2", "MLT7B4K2"],
    ["", ""],
  ])("normalizes %j to %j", (typed, stored) => {
    expect(normalizeInviteCode(typed)).toBe(stored);
  });

  it.each([
    ["m", "M"],
    ["mlt", "MLT"],
    ["mlt7", "MLT-7"],
    ["MLT-7b4", "MLT-7B4"],
    ["mlt 7b4 k2q", "MLT-7B4K2Q"],
    ["mlt-7b4k2q-extra", "MLT-7B4K2Q"],
    ["ml.t/7", "MLT-7"],
  ])("formats %j as typed to %j", (typed, shown) => {
    expect(formatInviteCodeInput(typed)).toBe(shown);
  });

  it.each([
    ["https://huni.example/join/MLT-7B4K2Q", "MLT-7B4K2Q"],
    ["Join us: https://preview.example/join/mlt-7b4k2q?utm=wa", "MLT-7B4K2Q"],
    ["mlt 7b4k2q", "MLT-7B4K2Q"],
    ["https://huni.example/join/", null],
    ["https://example.com/menu", null],
    ["WIFI:S:Kos;T:WPA;P:secret;;", null],
  ])("finds the code in %j: %j", (text, code) => {
    expect(inviteCodeIn(text)).toBe(code);
  });
});
