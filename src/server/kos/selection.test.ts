import { afterAll, describe, expect, it } from "vitest";
import { createTestOrg, deleteTestOrgs } from "../../../tests/helpers/orgs";
import { getAdminDb } from "../db/admin-client";
import { kos } from "../db/schema/huni";
import type { Actor, ActorKos } from "../permissions/can";
import { ALL_KOS, kosCookieValue, kosOptions, parseKosCookie, resolveKosChoice, singleKos } from "./selection";
import { eq } from "drizzle-orm";

afterAll(deleteTestOrgs);

const on: ActorKos = { archived: false, caretakerCanPost: true, caretakerCanBroadcast: true, caretakerCanRecordCash: true };
const base = { userId: "u1", orgId: "o1", memberId: "m1", isDemo: false, caretakerKosIds: [], tenantKosId: null, tenantState: null, tenantRoomId: null, tenancyId: null, accessUntil: null, ownerName: null };
const owner: Actor = { ...base, role: "owner", kos: { a: on, b: on, gone: { ...on, archived: true } } };
const caretaker: Actor = { ...base, role: "caretaker", caretakerKosIds: ["a", "b"], kos: { a: on, b: on } };
const options = [
  { id: "a", name: "Kos A", timeZone: "Asia/Jakarta" as const },
  { id: "b", name: "Kos B", timeZone: "Asia/Makassar" as const },
];

describe("the kos cookie", () => {
  it("belongs to one user in one org", () => {
    const value = kosCookieValue(owner, "b");
    expect(parseKosCookie(owner, value)).toBe("b");
    expect(parseKosCookie({ ...owner, userId: "u2" }, value)).toBeNull();
    expect(parseKosCookie({ ...owner, orgId: "o2" }, value)).toBeNull();
    expect(parseKosCookie(owner, undefined)).toBeNull();
    expect(parseKosCookie(owner, "u1.o1.b.extra")).toBeNull();
    expect(parseKosCookie(owner, "u1.o1.")).toBeNull();
  });
});

describe("resolveKosChoice", () => {
  it("keeps a valid stored kos, and All for owners", () => {
    expect(resolveKosChoice(owner, options, "b").selected).toBe("b");
    expect(resolveKosChoice(owner, options, ALL_KOS)).toEqual({ options, allowAll: true, selected: ALL_KOS });
  });

  it("falls back when the stored kos is gone, archived or another member's: All for owners, the first for caretakers", () => {
    for (const stored of [null, "gone", "elsewhere"]) {
      expect(resolveKosChoice(owner, options, stored).selected).toBe(ALL_KOS);
      expect(resolveKosChoice(caretaker, options, stored).selected).toBe("a");
    }
  });

  it("gives caretakers no All", () => {
    expect(resolveKosChoice(caretaker, options, ALL_KOS)).toEqual({ options, allowAll: false, selected: "a" });
  });

  it("refuses a kos can() refuses even if it's listed", () => {
    const narrow: Actor = { ...caretaker, kos: { a: on } };
    expect(resolveKosChoice(narrow, options, "b").selected).toBe("a");
  });

  it("selects nothing with no kos", () => {
    expect(resolveKosChoice({ ...caretaker, kos: {} }, [], "a").selected).toBeNull();
  });

  it("single-kos pages show the first kos under All", () => {
    expect(singleKos(resolveKosChoice(owner, options, ALL_KOS))?.id).toBe("a");
    expect(singleKos(resolveKosChoice(owner, options, "b"))?.id).toBe("b");
    expect(singleKos(resolveKosChoice(caretaker, [], null))).toBeNull();
  });
});

describe("kosOptions", () => {
  it("lists an owner's active kos oldest first, a caretaker's assigned kos, and nothing for a tenant", async () => {
    const org = await createTestOrg("kos-options");
    const db = getAdminDb();
    const [second] = await db.insert(kos).values({ orgId: org.orgId, name: "Kos Kedua", address: "" }).returning({ id: kos.id });
    const [archived] = await db
      .insert(kos)
      .values({ orgId: org.orgId, name: "Kos Lama", address: "", archivedAt: new Date() })
      .returning({ id: kos.id });
    const [first] = await db.select({ name: kos.name }).from(kos).where(eq(kos.id, org.kosId));
    const actorKos = { [org.kosId]: on, [second!.id]: on, [archived!.id]: { ...on, archived: true } };
    const ids = { orgId: org.orgId, isDemo: false, tenantKosId: null, tenantState: null, tenantRoomId: null, tenancyId: null, accessUntil: null, ownerName: null };

    const ownerOptions = await kosOptions({ ...ids, userId: org.ownerUserId, memberId: org.ownerMemberId, role: "owner", caretakerKosIds: [], kos: actorKos });
    expect(ownerOptions.map((o) => o.name)).toEqual([first!.name, "Kos Kedua"]);
    expect(ownerOptions[0]).toEqual(expect.objectContaining({ id: org.kosId, timeZone: "Asia/Jakarta" }));

    const careOptions = await kosOptions({
      ...ids,
      userId: org.caretakerUserId,
      memberId: org.caretakerMemberId,
      role: "caretaker",
      caretakerKosIds: [org.kosId],
      kos: { [org.kosId]: on },
    });
    expect(careOptions.map((o) => o.id)).toEqual([org.kosId]);

    expect(
      await kosOptions({ ...ids, userId: org.tenantUserId, memberId: org.tenantMemberId, role: "tenant", caretakerKosIds: [], kos: { [org.kosId]: on } }),
    ).toEqual([]);
  });
});
