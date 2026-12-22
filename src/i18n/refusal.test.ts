import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { ROOM_RANGE_ERRORS } from "@/lib/room-range";
import { refusalMessage, refusalValues } from "./refusal";

/** Refusals only joining, condition checks or a tenant's own screens can show. Session 3 words them. */
const ELSEWHERE = [
  "already-living-here",
  "already-member",
  "check-done",
  "default-area",
  "demo-user",
  "move-approved",
  "no-last-day",
  "not-an-image",
  "notice-confirmed",
  "notice-open",
  "photo-too-large",
  "request-open",
  "signed-out",
  "stay-overlaps",
  "too-soon",
];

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
  it("has a message for every refusal an owner screen can show", () => {
    const missing = [...thrown].filter((code) => !ELSEWHERE.includes(code) && !(code in en.refusal));
    expect(missing).toEqual([]);
  });

  it("fills every message without leaving a placeholder", () => {
    const sample = { today: "2026-12-22", defaultFrom: "2027-01-01", startsOn: "2026-06-15", count: 2, rooms: 2, room: "7B", name: "Deluxe", names: ["3D"] };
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
});
