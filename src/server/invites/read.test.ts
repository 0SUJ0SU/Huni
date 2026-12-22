import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { rupiah } from "@/i18n/format";
import { addDays, todayIn } from "@/lib/dates";
import { getAdminDb } from "@/server/db/admin-client";
import { inviteCode, room } from "@/server/db/schema/huni";
import { NotAllowed, NotFound } from "@/server/errors";
import { actorsOf } from "../../../tests/helpers/actors";
import { createTestOrg, deleteTestOrgs, insertRoom } from "../../../tests/helpers/orgs";
import { createCaretakerInvite, createTenantInvite, revokeInvite } from "./invites";
import { inviteDetail, inviteState } from "./read";

afterAll(deleteTestOrgs);

const db = () => getAdminDb();

describe("inviteState", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const later = new Date("2026-12-29T10:00:00Z");
  it("reads used before cancelled before expired", () => {
    expect(inviteState({ usedAt: null, revokedAt: null, expiresAt: later }, now)).toBe("open");
    expect(inviteState({ usedAt: null, revokedAt: null, expiresAt: now }, now)).toBe("expired");
    expect(inviteState({ usedAt: null, revokedAt: now, expiresAt: now }, now)).toBe("revoked");
    expect(inviteState({ usedAt: now, revokedAt: null, expiresAt: now }, now)).toBe("used");
  });
});

describe("inviteDetail on Neon", () => {
  it("gives the owner a tenant code with its room and price, and refuses others", async () => {
    const org = await createTestOrg("inv-read");
    const { owner, caretaker, tenant } = await actorsOf(org);
    const { roomId } = await insertRoom(db(), { orgId: org.orgId, kosId: org.kosId, name: "3D" });
    await db().update(room).set({ rentOverride: rupiah(1_950_000), groupLabel: "Floor 3" }).where(eq(room.id, roomId));
    const moveInOn = addDays(todayIn("Asia/Jakarta"), 3);
    const created = await createTenantInvite(owner, roomId, { moveInOn });

    expect(await inviteDetail(owner, created.inviteId)).toMatchObject({
      code: created.code,
      kind: "tenant",
      kosId: org.kosId,
      room: { id: roomId, name: "3D", groupLabel: "Floor 3", price: 1_950_000 },
      moveInOn,
      state: "open",
    });
    await expect(inviteDetail(caretaker, created.inviteId)).rejects.toBeInstanceOf(NotAllowed);
    await expect(inviteDetail(tenant, created.inviteId)).rejects.toBeInstanceOf(NotAllowed);

    await revokeInvite(owner, created.inviteId);
    expect((await inviteDetail(owner, created.inviteId)).state).toBe("revoked");
  });

  it("gives a caretaker code no room, and another org's code reads as not found", async () => {
    const org = await createTestOrg("inv-read-care");
    const { owner } = await actorsOf(org);
    const created = await createCaretakerInvite(owner, org.kosId);
    expect(await inviteDetail(owner, created.inviteId)).toMatchObject({ kind: "caretaker", room: null, moveInOn: null });

    await db().update(inviteCode).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(inviteCode.id, created.inviteId));
    expect((await inviteDetail(owner, created.inviteId)).state).toBe("expired");

    const other = await createTestOrg("inv-read-other");
    const { owner: stranger } = await actorsOf(other);
    await expect(inviteDetail(stranger, created.inviteId)).rejects.toBeInstanceOf(NotFound);
  });
});
