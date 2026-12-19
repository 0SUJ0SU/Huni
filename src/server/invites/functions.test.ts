/**
 * The pre-org functions. A lookup never returns another field, a code can't be
 * claimed twice even at once, a demo code returns only `demo`, the rate limit
 * holds and resets after 10 minutes, and app_sync_profile_name changes only the
 * caller's own profiles.
 */
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { createTestOrg, deleteTestOrgs, insertMember, insertRoom, insertStay, type TestOrg, testInviteCode } from "../../../tests/helpers/orgs";
import { rupiah } from "@/i18n/format";
import { closeAdminPool, getAdminDb, getAdminPool } from "../db/admin-client";
import { getAppPool } from "../db/app-client";
import { newId } from "../db/id";
import { joinAttempt } from "../db/schema/admin";
import { organization } from "../db/schema/auth";
import { inviteCode, kos, memberProfile, room, roomType } from "../db/schema/huni";
import { withoutOrg } from "../db/with-org";
import { syncProfileName } from "../profiles/sync-name";
import { normalizeInviteCode } from "@/lib/invite-code";
import { claimInvite, joinKeyHash, lookupInvite, releaseInvite } from "./functions";

afterAll(async () => {
  await deleteTestOrgs();
  await closeAdminPool();
});

const db = () => getAdminDb();

/** A fresh key per test, so rate-limit counts never leak between tests. */
const key = () => ({ ip: `203.0.113.${Math.floor(Math.random() * 250)}-${newId(6)}`, userId: null });

async function tenantCode(o: TestOrg, values: Partial<typeof inviteCode.$inferInsert> = {}): Promise<{ id: string; code: string }> {
  const { roomId } = await insertRoom(db(), { orgId: o.orgId, kosId: o.kosId, roomTypeId: o.roomTypeId, name: `R${newId(4)}` });
  const code = testInviteCode();
  const [row] = await db()
    .insert(inviteCode)
    .values({ orgId: o.orgId, kind: "tenant", code, kosId: o.kosId, roomId, moveInOn: "2027-01-01", createdBy: o.ownerMemberId, ...values })
    .returning({ id: inviteCode.id });
  return { id: row!.id, code };
}

async function caretakerCode(o: TestOrg, values: Partial<typeof inviteCode.$inferInsert> = {}): Promise<{ id: string; code: string }> {
  const code = testInviteCode();
  const [row] = await db()
    .insert(inviteCode)
    .values({ orgId: o.orgId, kind: "caretaker", code, kosId: o.kosId, createdBy: o.ownerMemberId, ...values })
    .returning({ id: inviteCode.id });
  return { id: row!.id, code };
}

const claimAs = (userId: string, code: string) => withoutOrg({ userId }, (tx) => claimInvite(tx, code, userId));

describe("app_invite_lookup", () => {
  it("returns the Join card for a valid tenant code: kos, room, type, the room's price, move-in date and owner", async () => {
    const o = await createTestOrg("lookup-tenant");
    await db().update(kos).set({ name: "Kos Melati 12", address: "Jl. Gejayan 27" }).where(eq(kos.id, o.kosId));
    await db().update(roomType).set({ name: "Deluxe", price: rupiah(1_750_000) }).where(eq(roomType.id, o.roomTypeId));
    const { code } = await tenantCode(o);
    expect(await lookupInvite(code, key())).toEqual({
      status: "valid",
      kind: "tenant",
      kosName: "Kos Melati 12",
      kosAddress: "Jl. Gejayan 27",
      roomName: expect.stringMatching(/^R/),
      roomTypeName: "Deluxe",
      price: 1_750_000,
      moveInOn: "2027-01-01",
      ownerName: expect.stringMatching(/^owner /),
    });
  });

  it("uses the room's own rent when it has one, and leaves room fields empty for a caretaker code", async () => {
    const o = await createTestOrg("lookup-own-rent");
    const { code } = await tenantCode(o);
    const [{ roomId }] = (await db().select({ roomId: inviteCode.roomId }).from(inviteCode).where(eq(inviteCode.code, code))) as [{ roomId: string }];
    await db().update(room).set({ rentOverride: rupiah(1_900_000) }).where(eq(room.id, roomId));
    expect(await lookupInvite(code, key())).toMatchObject({ status: "valid", price: 1_900_000 });

    const care = await caretakerCode(o);
    expect(await lookupInvite(care.code, key())).toMatchObject({
      status: "valid",
      kind: "caretaker",
      roomName: null,
      roomTypeName: null,
      price: null,
      moveInOn: null,
    });
  });

  it("shows the first day of a stay already booked in the room when the code's date is earlier", async () => {
    const o = await createTestOrg("lookup-booked");
    const { code } = await tenantCode(o, { moveInOn: "2027-01-01" });
    const [{ roomId }] = (await db().select({ roomId: inviteCode.roomId }).from(inviteCode).where(eq(inviteCode.code, code))) as [{ roomId: string }];
    const first = await insertMember(o.orgId, "tenant", "booked");

    // A stay that ended before the code's date changes nothing.
    await insertStay(db(), { orgId: o.orgId, roomId, memberIds: [first.memberId], startsOn: "2026-06-01", endsOn: "2026-12-31" });
    expect(await lookupInvite(code, key())).toMatchObject({ moveInOn: "2027-01-01" });

    const second = await insertMember(o.orgId, "tenant", "booked");
    await insertStay(db(), { orgId: o.orgId, roomId, memberIds: [second.memberId], startsOn: "2027-02-15" });
    expect(await lookupInvite(code, key())).toMatchObject({ moveInOn: "2027-02-15" });
  });

  it("keeps the code's date when it falls inside a stay that has already started", async () => {
    const o = await createTestOrg("lookup-current");
    const { code } = await tenantCode(o, { moveInOn: "2027-01-01" });
    const [{ roomId }] = (await db().select({ roomId: inviteCode.roomId }).from(inviteCode).where(eq(inviteCode.code, code))) as [{ roomId: string }];
    const first = await insertMember(o.orgId, "tenant", "current");
    await insertStay(db(), { orgId: o.orgId, roomId, memberIds: [first.memberId], startsOn: "2026-10-01" });
    expect(await lookupInvite(code, key())).toMatchObject({ moveInOn: "2027-01-01" });
  });

  it("accepts lowercase, spaces and a missing dash", async () => {
    const o = await createTestOrg("lookup-typed");
    const { code } = await caretakerCode(o);
    const typed = [code.toLowerCase(), code.replace("-", ""), ` ${code.slice(0, 3)} ${code.slice(4, 7)} ${code.slice(7)} `, code.replace("-", " - ")];
    for (const t of typed) expect((await lookupInvite(t, key())).status, t).toBe("valid");
  });

  it("says why a code can't be used, with only the owner's name", async () => {
    const o = await createTestOrg("lookup-states");
    const expired = await caretakerCode(o, { expiresAt: new Date(Date.now() - 60_000) });
    const used = await caretakerCode(o, { usedAt: new Date(), usedByMemberId: o.caretakerMemberId });
    const revoked = await caretakerCode(o, { revokedAt: new Date() });
    for (const [c, status] of [
      [expired, "expired"],
      [used, "used"],
      [revoked, "revoked"],
    ] as const) {
      expect(await lookupInvite(c.code, key())).toEqual({ status, ownerName: expect.stringMatching(/^owner /) });
    }
    expect(await lookupInvite("ZZZ-222222", key())).toEqual({ status: "not_found" });
  });

  it("answers only demo for a demo org's code, whatever its state", async () => {
    const o = await createTestOrg("lookup-demo");
    await db().update(organization).set({ isDemo: true }).where(eq(organization.id, o.orgId));
    const { code } = await tenantCode(o);
    const { rows } = await getAppPool().query(`select * from app_invite_lookup($1, $2)`, [code, joinKeyHash(key())]);
    expect(rows).toEqual([
      { status: "demo", kind: null, kos_name: null, kos_address: null, room_name: null, room_type_name: null, price: null, move_in_on: null, owner_name: null },
    ]);
  });

  it("returns exactly the Join page's fields and nothing else", async () => {
    const { rows } = await getAdminPool().query<{ cols: string[] }>(
      `select array(select n from unnest(proargnames, proargmodes) as x(n, m) where m = 't') as cols
         from pg_proc where proname = 'app_invite_lookup'`,
    );
    expect(rows[0]!.cols).toEqual([
      "status",
      "kind",
      "kos_name",
      "kos_address",
      "room_name",
      "room_type_name",
      "price",
      "move_in_on",
      "owner_name",
    ]);
  });

  it("records each lookup, counting only unknown codes as failures", async () => {
    const o = await createTestOrg("lookup-record");
    const k = key();
    const { code } = await caretakerCode(o);
    await lookupInvite(code, k);
    await lookupInvite("ZZZ-333333", k);
    const rows = await db().select({ ok: joinAttempt.ok }).from(joinAttempt).where(eq(joinAttempt.keyHash, joinKeyHash(k)));
    expect(rows.map((r) => r.ok).sort()).toEqual([false, true]);
  });

  it("refuses after 10 unknown codes in 10 minutes, for that key only, and lifts after 10 minutes", async () => {
    const o = await createTestOrg("lookup-limit");
    const { code } = await caretakerCode(o);
    const k = key();
    for (let i = 0; i < 10; i++) expect((await lookupInvite(`ZZZ-${String(i).padStart(6, "2")}`, k)).status).toBe("not_found");
    expect(await lookupInvite(code, k)).toEqual({ status: "rate_limited" });
    expect(await lookupInvite(code, { ...k, userId: "someone-else" })).toMatchObject({ status: "valid" });
    expect((await lookupInvite(code, key())).status).toBe("valid");

    // Ten minutes on by the database's clock, which can differ from this machine's.
    await db()
      .update(joinAttempt)
      .set({ createdAt: sql`now() - interval '10 minutes 1 second'` })
      .where(eq(joinAttempt.keyHash, joinKeyHash(k)));
    expect((await lookupInvite(code, k)).status).toBe("valid");
  });
});

describe("app_invite_claim and app_invite_release", () => {
  it("claims an open code once: where it leads and the owner, then 'used' for anyone after", async () => {
    const o = await createTestOrg("claim-once");
    const c = await caretakerCode(o);
    expect(await claimAs(o.tenantUserId, c.code.toLowerCase())).toEqual({
      status: "claimed",
      codeId: c.id,
      orgId: o.orgId,
      kind: "caretaker",
      kosId: o.kosId,
      roomId: null,
      moveInOn: null,
      ownerMemberId: o.ownerMemberId,
    });
    expect(await claimAs(o.caretakerUserId, c.code)).toEqual({ status: "used" });
  });

  it("gives one winner when two people claim at once", async () => {
    const o = await createTestOrg("claim-race");
    const c = await tenantCode(o);
    const results = await Promise.all(
      [o.tenantUserId, o.caretakerUserId, o.ownerUserId].map((userId) =>
        withoutOrg({ userId }, async (tx) => {
          const claim = await claimInvite(tx, c.code, userId);
          // Hold the lock a moment so the others queue behind it.
          await tx.execute(sql`select pg_sleep(0.2)`);
          return claim.status;
        }),
      ),
    );
    expect(results.sort()).toEqual(["claimed", "used", "used"]);
  });

  it("only claims for the signed-in user withoutOrg() set", async () => {
    const o = await createTestOrg("claim-self");
    const c = await caretakerCode(o);
    await expect(withoutOrg({ userId: o.tenantUserId }, (tx) => claimInvite(tx, c.code, o.caretakerUserId))).rejects.toThrow();
    await expect(withoutOrg({ userId: null }, (tx) => claimInvite(tx, c.code, o.caretakerUserId))).rejects.toThrow();
    expect(await lookupInvite(c.code, key())).toMatchObject({ status: "valid" });
  });

  it("won't claim expired, revoked, unknown or demo codes", async () => {
    const o = await createTestOrg("claim-refused");
    expect(await claimAs(o.tenantUserId, (await caretakerCode(o, { expiresAt: new Date(Date.now() - 60_000) })).code)).toEqual({ status: "expired" });
    expect(await claimAs(o.tenantUserId, (await caretakerCode(o, { revokedAt: new Date() })).code)).toEqual({ status: "revoked" });
    expect(await claimAs(o.tenantUserId, "ZZZ-444444")).toEqual({ status: "not_found" });
    const d = await createTestOrg("claim-demo");
    await db().update(organization).set({ isDemo: true }).where(eq(organization.id, d.orgId));
    expect(await claimAs(d.tenantUserId, (await caretakerCode(d)).code)).toEqual({ status: "demo" });
  });

  it("rolls back with the transaction it was made in", async () => {
    const o = await createTestOrg("claim-rollback");
    const c = await caretakerCode(o);
    await expect(
      withoutOrg({ userId: o.tenantUserId }, async (tx) => {
        await claimInvite(tx, c.code, o.tenantUserId);
        throw new Error("a later step failed");
      }),
    ).rejects.toThrow("a later step failed");
    expect(await claimAs(o.tenantUserId, c.code)).toMatchObject({ status: "claimed" });
  });

  it("releases a fresh claim no member holds, and nothing else", async () => {
    const o = await createTestOrg("release");
    const c = await caretakerCode(o);
    await claimAs(o.tenantUserId, c.code);
    expect(await releaseInvite(c.id)).toBe(true);
    expect(await releaseInvite(c.id)).toBe(false);
    expect(await claimAs(o.tenantUserId, c.code)).toMatchObject({ status: "claimed" });

    // Tied to a member: a finished join stays.
    await db().update(inviteCode).set({ usedByMemberId: o.caretakerMemberId }).where(eq(inviteCode.id, c.id));
    expect(await releaseInvite(c.id)).toBe(false);

    // An old claim stays.
    const old = await caretakerCode(o, { usedAt: new Date(Date.now() - 11 * 60 * 1000) });
    expect(await releaseInvite(old.id)).toBe(false);
  });
});

describe("app_sync_profile_name", () => {
  it("renames the caller's profiles in every org, and no one else's", async () => {
    const o = await createTestOrg("sync-a");
    const p = await createTestOrg("sync-b");
    // The tenant of org A is also a member of org B.
    const memberId = newId();
    await getAdminPool().query(`insert into member (id, organization_id, user_id, role, created_at) values ($1, $2, $3, 'tenant', now())`, [
      memberId,
      p.orgId,
      o.tenantUserId,
    ]);

    expect(await syncProfileName({ userId: o.tenantUserId, orgId: o.orgId }, "  Rani Pratiwi ")).toBe(2);
    const names = await db().select({ memberId: memberProfile.memberId, name: memberProfile.displayName }).from(memberProfile);
    const nameOf = (id: string) => names.find((n) => n.memberId === id)?.name;
    expect([nameOf(o.tenantMemberId), nameOf(memberId)]).toEqual(["Rani Pratiwi", "Rani Pratiwi"]);
    expect(nameOf(o.ownerMemberId)).toMatch(/^owner /);
    expect(nameOf(p.tenantMemberId)).toMatch(/^tenant /);

    expect(await syncProfileName({ userId: o.tenantUserId, orgId: o.orgId }, "   ")).toBe(0);
    expect(await syncProfileName({ userId: o.tenantUserId, orgId: o.orgId }, "Rani Pratiwi")).toBe(0);
  });
});

describe("normalising", () => {
  it("normalizeInviteCode() matches app_normalize_invite_code() exactly", async () => {
    const inputs = ["MLT-7B4K2Q", "mlt7b4k2q", " mlt - 7b4	k2q ", "MLT--7B4K2Q", "mlt7b4k2", "mlt7b4k2q9", "", "é-abc"];
    const fromDb = await Promise.all(
      inputs.map(async (input) => {
        const { rows } = await db().execute<{ code: string }>(sql`select app_normalize_invite_code(${input}) as code`);
        return rows[0]!.code;
      }),
    );
    expect(fromDb).toEqual(inputs.map(normalizeInviteCode));
  });
});

describe("pre-org transactions and privileges", () => {
  it("withoutOrg() shows no org rows", async () => {
    const o = await createTestOrg("pre-org");
    const seen = await withoutOrg({ userId: o.tenantUserId }, async (tx) => {
      const { rows } = await tx.execute<{ n: number }>(sql`select (select count(*) from invite_code)::int + (select count(*) from member_profile)::int as n`);
      return rows[0]!.n;
    });
    expect(seen).toBe(0);
  });

  it("app_user can't touch join_attempt directly", async () => {
    await expect(getAppPool().query(`select count(*) from join_attempt`)).rejects.toThrow(/permission denied/);
  });

  it("each function is SECURITY DEFINER with a fixed search_path, executable by app_user and not by PUBLIC", async () => {
    const { rows } = await getAdminPool().query<{ name: string; definer: boolean; config: string[] | null; app: boolean; pub: boolean }>(
      `select p.proname as name, p.prosecdef as definer, p.proconfig as config,
              has_function_privilege('app_user', p.oid, 'EXECUTE') as app,
              (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')) as pub
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.proname in ('app_invite_lookup', 'app_invite_claim', 'app_invite_release', 'app_sync_profile_name', 'app_org_owner_name')
        order by p.proname`,
    );
    expect(rows).toHaveLength(5);
    for (const r of rows) {
      expect({ name: r.name, definer: r.definer, app: r.app, pub: r.pub }).toEqual({ name: r.name, definer: true, app: true, pub: false });
      expect(r.config?.some((c) => c.startsWith("search_path="))).toBe(true);
    }
  });
});
