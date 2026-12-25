import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { ROOM_RANGE_ERRORS } from "@/lib/room-range";
import { refusalMessage, refusalValues } from "./refusal";

/** Every refusal joining can end in, worded in `joinRefusal`. */
const JOINING = [
  "signed-out",
  "demo-user",
  "code-not-found",
  "code-used",
  "code-revoked",
  "code-expired",
  "code-demo",
  "code-rate-limited",
  "already-living-here",
  "already-member",
  "room-full",
  "stay-overlaps",
];
/** Only joining throws these, so `refusal` has no message for them. */
const JOINING_ONLY = JOINING.filter((code) => !["code-used", "room-full"].includes(code));

function serverFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? serverFiles(join(dir, e.name)) : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [join(dir, e.name)] : [],
  );
}

const thrown = new Set(serverFiles("src/server").flatMap((f) => [...readFileSync(f, "utf8").matchAll(/new Refused\("([a-z-]+)"/g)].map((m) => m[1]!)));
for (const error of ROOM_RANGE_ERRORS) thrown.add(`range-${error}`);

const t = createTranslator({ locale: "en", messages: en, namespace: "refusal" });
const say = (code: string, params: Record<string, string | number | readonly string[]> = {}) => refusalMessage(t, { code, params }, "en");

describe("refusal messages", () => {
  it("has a message for every refusal a writer can throw", () => {
    const missing = [...thrown].filter((code) => !JOINING_ONLY.includes(code) && !(code in en.refusal));
    expect(missing).toEqual([]);
  });

  it("has a message for every way joining is refused", () => {
    expect(JOINING.filter((code) => !(code in en.joinRefusal))).toEqual([]);
    const inJoining = [...readFileSync("src/server/invites/redeem.ts", "utf8").matchAll(/new Refused\("([a-z-]+)"/g)].map((m) => m[1]!);
    expect(inJoining.filter((code) => !JOINING.includes(code))).toEqual([]);
  });

  it("fills every message without leaving a placeholder", () => {
    const sample = { today: "2026-12-22", defaultFrom: "2027-01-01", startsOn: "2026-06-15", count: 2, rooms: 2, earliest: "2027-01-22", room: "7B", name: "Deluxe", names: ["3D"] };
    for (const code of Object.keys(en.refusal).filter((k) => k !== "invalid")) {
      const text = say(code, sample);
      expect(text, code).not.toMatch(/[{}]/);
      expect(text, code).not.toBe("");
    }
  });

  it("lists names and counts them", () => {
    expect(say("names-taken", { names: ["3D"] })).toBe("There's already a room 3D.");
    expect(say("names-taken", { names: ["3D", "3E", "3F"] })).toBe("There are already rooms 3D, 3E and 3F.");
  });

  it("writes days the way the boards do", () => {
    expect(say("before-start", { startsOn: "2026-06-15" })).toBe("Pick Mon, 15 Jun or later, when they moved in.");
    expect(refusalValues({ today: "2027-01-31", roomId: "abc" }, "id")).toEqual({ today: "Min, 31 Jan", roomId: "abc" });
  });

  it("counts people in a kos that can't be archived", () => {
    expect(say("kos-has-tenants", { count: 1 })).toBe("1 person lives here or is moving in. Only an empty kos can be archived.");
    expect(say("kos-has-tenants", { count: 12 })).toBe("12 people live here or are moving in. Only an empty kos can be archived.");
  });

  it("falls back for a field or code without a message of its own", () => {
    expect(say("invalid", { field: "noticePeriodDays" })).toBe("Pick 0 to 90 days.");
    expect(say("invalid", { field: "somethingNew" })).toBe("Check this and try again.");
    expect(say("not-a-code")).toBe("Couldn't save. Try again.");
  });

  it("names the owner, or says the owner when the name can't be read", () => {
    expect(say("notice-confirmed", { owner: "Ibu Sari" })).toBe("Ibu Sari has confirmed this date. To change it, ask Ibu Sari.");
    expect(say("notice-confirmed", { owner: "" })).toBe("The owner has confirmed this date. To change it, ask the owner.");
    expect(say("too-soon", { earliest: "2027-01-22" })).toBe("Pick Fri, 22 Jan or later.");
  });
});

describe("joining refusals", () => {
  const join = createTranslator({ locale: "en", messages: en, namespace: "joinRefusal" });
  const sayJoin = (code: string, params: Record<string, string> = {}) => refusalMessage(join, { code, params }, "en");

  it("reads as the StatesJoin board does", () => {
    const owner = "Ibu Sari";
    expect(sayJoin("code-used", { owner })).toBe("This code has been used. Each code works once, so ask Ibu Sari for a new one.");
    expect(sayJoin("code-revoked", { owner })).toBe("This code was cancelled. Ask Ibu Sari for a new one.");
    expect(sayJoin("code-expired")).toBe("This code has expired. Ask the owner for a new one.");
    expect(sayJoin("room-full", { room: "7B", owner })).toBe("Room 7B is full. Ask Ibu Sari about another room.");
    expect(sayJoin("already-living-here", { room: "7B", owner })).toBe("You already live in room 7B. Ask Ibu Sari to move you.");
    expect(sayJoin("already-member", { kos: "Kos Melati 12", role: "tenant" })).toBe("You're already part of Kos Melati 12 as a tenant.");
    expect(sayJoin("already-member", { kos: "Kos Melati 12", role: "owner" })).toBe("You're already part of Kos Melati 12 as the owner.");
  });

  it("fills every message without leaving a placeholder", () => {
    for (const code of Object.keys(en.joinRefusal).filter((k) => k !== "invalid")) {
      expect(sayJoin(code, { room: "7B", kos: "Kos Melati 12", role: "caretaker" }), code).not.toMatch(/[{}]|joinRefusal/);
    }
  });
});
