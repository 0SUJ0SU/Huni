import { describe, expect, it } from "vitest";
import { INVITE_CODE_ALPHABET, isInviteCode } from "@/lib/invite-code";
import { generateInviteCode, invitePrefix, randomCodePart } from "./code";

describe("invitePrefix()", () => {
  it.each([
    ["Kos Melati 12", "MLT"],
    ["Melati", "MLT"],
    ["Anggrek", "ANG"],
    ["Kos Ayu", "AYU"],
    ["Kost Mawar Indah", "MWR"],
    ["Wisma Cendana", "WSM"],
    ["Kos Élan", "ELN"],
    ["Rumah 88", "RMH"],
    ["Kos", "KOS"],
    ["Kos 12", "KOS"],
    ["Yo", "KOS"],
    ["", "KOS"],
    ["Kos Ai", "KOS"],
    ["Ide", "IDE"],
  ])("%j → %s", (name, prefix) => {
    expect(invitePrefix(name)).toBe(prefix);
  });
});

describe("randomCodePart()", () => {
  it("draws six characters from the alphabet", () => {
    for (let i = 0; i < 200; i++) {
      const part = randomCodePart();
      expect(part).toMatch(/^[2-9A-HJKMNP-Z]{6}$/);
    }
  });

  it("maps bytes below 248 straight onto the alphabet and skips the rest", () => {
    // 248 = 8 × 31: bytes 248 to 255 would favour the first eight characters.
    const bytes = [255, 248, 0, 30, 31, 247, 249, 62, 1];
    let calls = 0;
    const part = randomCodePart((n) => {
      calls++;
      return Uint8Array.from({ length: n }, (_, i) => bytes[i] ?? 0);
    });
    expect(part).toBe([0, 30, 31, 247, 62, 1].map((b) => INVITE_CODE_ALPHABET[b % 31]).join(""));
    expect(calls).toBe(1);
  });

  it("asks for more bytes when a batch runs out", () => {
    let calls = 0;
    const part = randomCodePart((n) => {
      calls++;
      return new Uint8Array(n).fill(calls === 1 ? 255 : 5);
    });
    expect(part).toBe(INVITE_CODE_ALPHABET[5]!.repeat(6));
    expect(calls).toBe(2);
  });

  it("uses every character, roughly evenly", () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 5000; i++) for (const ch of randomCodePart()) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    expect(counts.size).toBe(31);
    // 30,000 draws: about 968 each. Far outside these bounds means a bias, not chance.
    for (const n of counts.values()) expect(n).toBeGreaterThan(750);
    for (const n of counts.values()) expect(n).toBeLessThan(1200);
  });
});

describe("generateInviteCode()", () => {
  it("makes a stored-form code from the kos name", () => {
    const code = generateInviteCode("Kos Melati 12");
    expect(code).toMatch(/^MLT-/);
    expect(isInviteCode(code)).toBe(true);
  });
});
