import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { NOTIFICATION_KINDS, type NotificationKind, type NotificationParams } from "@/server/notifications/notify";
import type { Update } from "@/server/notifications/read";
import { rupiah } from "./format";
import { updateText } from "./updates";

const t = createTranslator({ locale: "en", messages: en, namespace: "updates" });

const params: NotificationParams = {
  "tenant.joined": { memberId: "m", roomId: "r" },
  "caretaker.joined": { memberId: "m" },
  "moveRequest.decided": { requestId: "q", toRoomId: "r", outcome: "approved", moveOn: "2027-02-01" },
  "room.freed": { roomId: "r", freeFrom: "2027-02-01" },
  "moveOut.sent": { noticeId: "n", memberId: "m", lastDay: "2027-01-31" },
  "moveOut.withdrawn": { noticeId: "n", memberId: "m" },
  "moveOut.confirmed": { noticeId: "n", lastDay: "2027-01-31" },
  "moveOut.cancelled": { noticeId: "n" },
  "stay.moved": { fromRoomId: "f", toRoomId: "r", moveOn: "2027-02-01" },
  "stay.ended": { roomId: "r", lastDay: "2027-01-31" },
  "price.changed": { tenancyId: "s", roomId: "r", amount: rupiah(1_850_000), fromDate: "2027-02-01" },
};

const update = (kind: NotificationKind, over: Partial<Update> = {}) =>
  ({
    id: "u",
    kind,
    params: params[kind],
    names: { person: "Budi Santoso", room: "2C", fromRoom: "2A", moveRoom: "7B", roommate: "Ayu Kartika" },
    kosName: "Kos Melati 12",
    timeZone: "Asia/Jakarta",
    at: "2026-12-25T02:00:00Z",
    unread: true,
    ...over,
  }) as Update;

describe("updateText", () => {
  it.each([
    ["tenant.joined", "Budi Santoso joined", "Room 2C"],
    ["caretaker.joined", "Budi Santoso joined as caretaker", "Kos Melati 12"],
    ["moveRequest.decided", "Ibu Sari approved your move to 2C on Mon, 1 Feb", null],
    ["room.freed", "2C is free from Mon, 1 Feb", "Ibu Sari chooses who gets it"],
    ["moveOut.sent", "Budi Santoso is moving out", "2C, last day Sun, 31 Jan"],
    ["moveOut.withdrawn", "Budi Santoso is staying", "Withdrew the notice for 2C"],
    ["moveOut.confirmed", "Ibu Sari confirmed your last day", "Sun, 31 Jan"],
    ["moveOut.cancelled", "Ibu Sari cancelled your move-out notice", "You're staying in 2C"],
    ["stay.moved", "Ibu Sari booked your move to 2C", "From 2A on Mon, 1 Feb"],
    ["stay.ended", "Ibu Sari set your last day in 2C", "Last day Sun, 31 Jan"],
    ["price.changed", "New rent for 2C", "Rp1.850.000 a month from Mon, 1 Feb"],
  ] as const)("words %s", (kind, title, line) => {
    expect(updateText(t, update(kind), "Ibu Sari", "en")).toEqual({ title, line });
  });

  it("says checked out once the last day has come, by the kos's own date", () => {
    // 23:30 on 30 January in Jakarta, then 00:30 on the 31st. Both are the 30th in UTC.
    const title = (at: string) => updateText(t, update("stay.ended", { at }), "Ibu Sari", "en").title;
    expect(title("2027-01-30T16:30:00Z")).toBe("Ibu Sari set your last day in 2C");
    expect(title("2027-01-30T17:30:00Z")).toBe("Ibu Sari checked you out of 2C");
  });

  it("starts the line with the kos for an owner with more than one", () => {
    const line = (kind: NotificationKind) => updateText(t, update(kind), "Ibu Sari", "en", { showKos: true }).line;
    expect(line("tenant.joined")).toBe("Kos Melati 12. Room 2C");
    expect(line("caretaker.joined")).toBe("Kos Melati 12");
  });

  it("words a declined move and a cancelled one differently", () => {
    const decided = (over: object) => update("moveRequest.decided", { params: { requestId: "q", toRoomId: "r", ...over } } as Partial<Update>);
    expect(updateText(t, decided({ outcome: "declined", moveOn: null }), "Ibu Sari", "en")).toEqual({ title: "Ibu Sari declined your move to 2C", line: null });
    expect(updateText(t, decided({ outcome: "cancelled", moveOn: "2027-02-01" }), "Ibu Sari", "en")).toEqual({
      title: "Your move to 2C on Mon, 1 Feb is cancelled",
      line: null,
    });
  });

  it("says which move a notice cancelled, and who else was moving", () => {
    const sent = (withMemberId: string | null) =>
      update("moveOut.sent", { params: { ...params["moveOut.sent"], moveRoomId: "v", moveOn: "2027-01-02", withMemberId } } as Partial<Update>);
    const line = (u: Update) => updateText(t, u, "Ibu Sari", "en").line;
    expect(line(sent(null))).toBe("2C, last day Sun, 31 Jan. Move to 7B on Sat, 2 Jan cancelled");
    expect(line(sent("w"))).toBe("2C, last day Sun, 31 Jan. Move to 7B on Sat, 2 Jan cancelled, for Ayu too");
  });

  it("never shows a key or a placeholder, names missing or not", () => {
    for (const kind of NOTIFICATION_KINDS) {
      const { title, line } = updateText(t, update(kind, { names: { person: null, room: null, fromRoom: null, moveRoom: null, roommate: null } }), null, "en");
      expect(`${title} ${line ?? ""}`, kind).not.toMatch(/[{}]|updates\./);
    }
  });
});
