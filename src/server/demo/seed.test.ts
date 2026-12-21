import { describe, expect, it } from "vitest";
import { INVITE_CODE_PATTERN } from "../db/schema/huni";
import { demoFixture } from "./fixture";
import { buildDemoRows } from "./seed";

const NOW = new Date("2026-12-19T05:00:00Z");
const rows = buildDemoRows(demoFixture, "org-1", NOW);

const memberNamed = (name: string) => rows.people.find((p) => p.name === name)!.memberId;
const roomNamed = (kosName: string, name: string) => {
  const kosId = rows.kos.find((k) => k.name === kosName)!.id;
  return rows.rooms.find((r) => r.kosId === kosId && r.name === name)!.id;
};
const occupancyOf = (name: string) => rows.occupancies.find((o) => o.memberId === memberNamed(name))!;
const updatesFor = (name: string) =>
  rows.notifications
    .filter((n) => n.memberId === memberNamed(name))
    .map((n) => n.kind)
    .sort();

describe("buildDemoRows", () => {
  it("signs in as Ibu Sari, Pak Joko and Rani, and gives everyone a phone", () => {
    expect(rows.people.filter((p) => p.signsInAs).map((p) => [p.signsInAs, p.name])).toEqual([
      ["owner", "Ibu Sari"],
      ["caretaker", "Pak Joko"],
      ["tenant", "Rani Pratiwi"],
    ]);
    expect(rows.profiles).toHaveLength(rows.people.length);
    for (const p of rows.profiles) expect(p.phone).toMatch(/^\+62/);
    expect(rows.profiles.find((p) => p.memberId === memberNamed("Rani Pratiwi"))).toMatchObject({
      emergencyName: "Ibu Wati",
      emergencyRelation: "Mother",
    });
  });

  it("puts every row in the org and never reuses an id", () => {
    const all = Object.entries(rows).flatMap(([table, list]) => (table === "people" || table === "profiles" ? [] : (list as { orgId: string }[])));
    for (const row of all) expect(row.orgId).toBe("org-1");
    const ids = all.flatMap((r) => ("id" in r && r.id ? [r.id as string] : []));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("assigns Pak Joko to Kos Anggrek and Bu Ani to Kos Melati", () => {
    const kosOf = (name: string) => rows.caretakerAssignments.find((a) => a.memberId === memberNamed(name))!.kosId;
    expect(kosOf("Pak Joko")).toBe(rows.kos[0]!.id);
    expect(kosOf("Bu Ani")).toBe(rows.kos[1]!.id);
  });

  it("puts Ayu in Rani's stay from 1 Dec, and ends Dewi's stay 20 days ago before Wulan's starts today", () => {
    const rani = occupancyOf("Rani Pratiwi");
    const ayu = occupancyOf("Ayu Kartika");
    expect(ayu.tenancyId).toBe(rani.tenancyId);
    expect(ayu.startsOn).toBe("2026-12-01");
    expect(rows.tenancies.find((t) => t.id === rani.tenancyId)!.startsOn).toBe(rani.startsOn);
    const dewi = occupancyOf("Dewi Lestari");
    expect(dewi.endsOn).toBe("2026-11-29");
    expect(rows.tenancies.find((t) => t.id === dewi.tenancyId)!.endsOn).toBe("2026-11-29");
    expect(occupancyOf("Wulan Sari")).toMatchObject({ roomId: dewi.roomId, startsOn: "2026-12-19", endsOn: null });
  });

  it("keeps each room's stays apart and every occupant inside their stay", () => {
    const byRoom = Map.groupBy(rows.tenancies, (t) => t.roomId);
    for (const stays of byRoom.values()) {
      const sorted = [...stays].sort((a, b) => a.startsOn.localeCompare(b.startsOn));
      for (let i = 1; i < sorted.length; i++) expect(sorted[i - 1]!.endsOn! < sorted[i]!.startsOn).toBe(true);
    }
    for (const o of rows.occupancies) {
      const t = rows.tenancies.find((x) => x.id === o.tenancyId)!;
      expect(o.roomId).toBe(t.roomId);
      expect(o.startsOn >= t.startsOn).toBe(true);
      if (t.endsOn) expect(o.endsOn! <= t.endsOn).toBe(true);
    }
  });

  it("charges the corner room its own rent and gives new Deluxe tenants in Anggrek the new price", () => {
    const corner = roomNamed("Kos Anggrek", "9A");
    expect(rows.rooms.find((r) => r.id === corner)!.rentOverride).toBe(1_950_000);
    const cornerStay = rows.tenancies.find((t) => t.roomId === corner)!;
    expect(rows.rents.filter((r) => r.tenancyId === cornerStay.id).map((r) => r.amount)).toEqual([1_950_000]);

    const deluxe = (kos: number) => rows.roomTypes.find((t) => t.kosId === rows.kos[kos]!.id && t.name === "Deluxe")!.price;
    expect(deluxe(0)).toBe(1_850_000);
    expect(deluxe(1)).toBe(1_750_000);
  });

  it("moves current Deluxe stays in Anggrek to Rp1.850.000 from 1 Jan, and tells their tenants", () => {
    const changes = rows.rents.filter((r) => r.reason === "price_change");
    const stayOf = (name: string) => occupancyOf(name).tenancyId;
    expect(changes.map((r) => r.tenancyId).sort()).toEqual([stayOf("Rani Pratiwi"), stayOf("Nadia Safitri")].sort());
    for (const r of changes) expect(r).toMatchObject({ amount: 1_850_000, fromDate: "2027-01-01", createdBy: memberNamed("Ibu Sari") });
    const told = rows.notifications.filter((n) => n.kind === "price.changed").map((n) => n.memberId);
    expect(told.sort()).toEqual(["Rani Pratiwi", "Ayu Kartika", "Nadia Safitri"].map(memberNamed).sort());
    for (const r of rows.rents.filter((x) => x.reason === "start")) {
      expect(r.fromDate).toBe(rows.tenancies.find((t) => t.id === r.tenancyId)!.startsOn);
    }
  });

  it("has Budi's notice sent and waiting, two people waiting for 2D and Agus asking for the free 2C", () => {
    const budi = occupancyOf("Budi Santoso");
    expect(rows.moveOutNotices).toEqual([
      expect.objectContaining({ occupancyId: budi.id, memberId: budi.memberId, lastDay: "2027-01-09", status: "sent" }),
    ]);
    const requests = rows.moveRequests.map((r) => ({
      who: rows.people.find((p) => p.memberId === r.memberId)!.name,
      to: rows.rooms.find((x) => x.id === r.toRoomId)!.name,
      status: r.status,
      position: r.position,
    }));
    expect(requests).toEqual([
      { who: "Rani Pratiwi", to: "7A", status: "declined", position: 1 },
      { who: "Agus Setiawan", to: "2C", status: "pending", position: 1 },
      { who: "Nadia Safitri", to: "2D", status: "waiting", position: 1 },
      { who: "Sinta Anggraini", to: "2D", status: "waiting", position: 2 },
    ]);
    const declined = rows.moveRequests[0]!;
    expect(declined.decidedBy).toBe(memberNamed("Ibu Sari"));
    expect(declined.fromRoomId).toBe(roomNamed("Kos Anggrek", "7B"));
  });

  it("leaves an open tenant code on 9B for a move-in in five days", () => {
    expect(rows.inviteCodes).toHaveLength(1);
    const code = rows.inviteCodes[0]!;
    expect(code.code).toMatch(new RegExp(INVITE_CODE_PATTERN));
    expect(code.code.startsWith("ANG-")).toBe(true);
    expect(code).toMatchObject({ kind: "tenant", roomId: roomNamed("Kos Anggrek", "9B"), moveInOn: "2026-12-24" });
    expect(code.usedAt ?? null).toBeNull();
    expect(code.expiresAt!.getTime()).toBeGreaterThan(NOW.getTime());
  });

  it("records 7B's move-in with seed photos, and Dewi's move-in and move-out, all by Pak Joko", () => {
    const checksOf = (name: string) => rows.checks.filter((c) => c.occupancyId === occupancyOf(name).id);
    const [sevenB] = checksOf("Rani Pratiwi");
    expect(sevenB).toMatchObject({ kind: "move_in", keysCount: 2, keysTotal: null });
    const items = rows.checkItems.filter((i) => i.checkId === sevenB!.id);
    expect(items.map((i) => i.photoPath)).toEqual([
      "seed/checks/bed.jpg",
      "seed/checks/wardrobe.jpg",
      "seed/checks/bathroom.jpg",
      "seed/checks/ac_lights.jpg",
    ]);
    expect(items.find((i) => i.area === "bathroom")).toMatchObject({ flagged: true });

    const dewi = checksOf("Dewi Lestari");
    expect(dewi.map((c) => [c.kind, c.keysCount, c.keysTotal])).toEqual([
      ["move_in", 2, null],
      ["move_out", 2, 2],
    ]);
    const out = dewi.find((c) => c.kind === "move_out")!;
    expect(out.doneAt!.toISOString().slice(0, 10)).toBe("2026-11-29");
    for (const c of rows.checks) expect(c.doneBy).toBe(memberNamed("Pak Joko"));
    expect(rows.checkItems.filter((i) => i.checkId !== sevenB!.id).every((i) => i.photoPath === null)).toBe(true);
    expect(rows.checks.some((c) => c.occupancyId === occupancyOf("Wulan Sari").id)).toBe(false);
  });

  it("gives Ibu Sari and Rani Updates, with ones older than a week read", () => {
    expect(updatesFor("Ibu Sari")).toEqual(["caretaker.joined", "moveOut.sent", "tenant.joined", "tenant.joined"]);
    expect(updatesFor("Rani Pratiwi")).toEqual(["moveRequest.decided", "price.changed"]);
    // No Update kind goes to a caretaker yet.
    expect(updatesFor("Pak Joko")).toEqual([]);
    for (const n of rows.notifications) {
      const old = NOW.getTime() - n.createdAt!.getTime() > 7 * 86_400_000;
      expect(n.readAt !== null, n.kind).toBe(old);
    }
    const joined = rows.notifications.filter((n) => n.kind === "tenant.joined").map((n) => n.params!.memberId);
    expect(joined).toEqual([memberNamed("Ayu Kartika"), memberNamed("Wulan Sari")]);
  });

  it("dates nothing after now", () => {
    const stamps = [...rows.notifications, ...rows.moveRequests, ...rows.checks, ...rows.inviteCodes, ...rows.moveOutNotices, ...rows.rents]
      .flatMap((r) => [r.createdAt, "decidedAt" in r ? r.decidedAt : null, "doneAt" in r ? r.doneAt : null])
      .filter((d): d is Date => d instanceof Date);
    for (const d of stamps) expect(d.getTime()).toBeLessThanOrEqual(NOW.getTime());
  });
});
