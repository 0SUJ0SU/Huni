import { describe, expect, it } from "vitest";
import { ACTIONS, type Action } from "./actions";
import { type Actor, type ActorKos, can, type Target } from "./can";

/**
 * Persona × action × kos × target × toggle matrix.
 *
 * Personas: owner, assigned caretaker, and current, upcoming and former tenants
 * (former within the 90 days). A removed caretaker and a former tenant past the
 * 90 days never become actors, which session.test.ts covers. An unassigned
 * caretaker is covered below the matrix.
 *
 * Kos columns, from the actor's point of view:
 * - own: owner → a kos in their org, caretaker → an assigned kos, tenant → their kos
 * - unassigned: another kos in the same org (assigned to someone else, not their home)
 * - otherOrg: a kos from another org
 * - archived: their own kos, archived (for a caretaker: assigned, then archived)
 * - none: no kosId given
 *
 * Targets: mine (the tenant's room, the actor's own member id, a stay they
 * lived in, a notice still `sent`), others (another room, another member, a
 * stay without them), confirmed (mine, with the notice confirmed) and none.
 */
const COLUMNS = ["own", "unassigned", "otherOrg", "archived", "none"] as const;
type Column = (typeof COLUMNS)[number];

const PERSONAS = ["owner", "caretaker", "current", "upcoming", "former"] as const;
type Persona = (typeof PERSONAS)[number];

const TARGETS = ["mine", "others", "confirmed", "none"] as const;
type TargetCase = (typeof TARGETS)[number];

/** One letter per column, in COLUMNS order: Y allowed, N refused. Toggles on, target `mine`. */
const OWNER_ONLY_WRITE = { owner: "YYNNN", caretaker: "NNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" };
const NOBODY_BUT_CURRENT = { owner: "NNNNN", caretaker: "NNNNN", current: "YNNNN", upcoming: "NNNNN", former: "NNNNN" };
const EVERYONE_OWN = { owner: "YYYYY", caretaker: "YYYYY", current: "YYYYY", upcoming: "YYYYY", former: "YYYYY" };

const EXPECTED: Record<Action, Record<Persona, string>> = {
  "kos.read": { owner: "YYNYN", caretaker: "YNNNN", current: "YNNYN", upcoming: "YNNYN", former: "YNNYN" },
  "kos.create": { owner: "YYYYY", caretaker: "NNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
  "kos.update": OWNER_ONLY_WRITE,
  "kos.archive": OWNER_ONLY_WRITE,
  "kos.restore": { owner: "YYNYN", caretaker: "NNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
  "kos.settings.update": OWNER_ONLY_WRITE,
  "room.read": { owner: "YYNYN", caretaker: "YNNNN", current: "YNNYN", upcoming: "YNNYN", former: "NNNNN" },
  "room.create": OWNER_ONLY_WRITE,
  "room.update": OWNER_ONLY_WRITE,
  "room.archive": OWNER_ONLY_WRITE,
  "room.restore": OWNER_ONLY_WRITE,
  "room.setRent": OWNER_ONLY_WRITE,
  "room.browse": NOBODY_BUT_CURRENT,
  "roomType.read": { owner: "YYNYN", caretaker: "YNNNN", current: "YNNYN", upcoming: "YNNYN", former: "NNNNN" },
  "roomType.create": OWNER_ONLY_WRITE,
  "roomType.update": OWNER_ONLY_WRITE,
  "roomType.archive": OWNER_ONLY_WRITE,
  "roomType.changePrice": OWNER_ONLY_WRITE,
  "member.read": { owner: "YYNYN", caretaker: "YNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
  "occupant.read": { owner: "YYNYN", caretaker: "YNNNN", current: "YNNYN", upcoming: "YNNYN", former: "NNNNN" },
  "occupant.readEmergency": { owner: "YYNYN", caretaker: "NNNNN", current: "YNNYN", upcoming: "YNNYN", former: "NNNNN" },
  "invite.tenant.create": OWNER_ONLY_WRITE,
  "invite.tenant.revoke": OWNER_ONLY_WRITE,
  "invite.caretaker.create": OWNER_ONLY_WRITE,
  "invite.caretaker.revoke": OWNER_ONLY_WRITE,
  "caretaker.manage": OWNER_ONLY_WRITE,
  "stay.move": OWNER_ONLY_WRITE,
  "stay.end": OWNER_ONLY_WRITE,
  "stay.cancel": OWNER_ONLY_WRITE,
  "check.perform": { owner: "YYNNN", caretaker: "YNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
  "check.read": { owner: "YYNYN", caretaker: "YNNNN", current: "YNNYN", upcoming: "YNNYN", former: "NNNNN" },
  "moveRequest.create": NOBODY_BUT_CURRENT,
  "moveRequest.withdraw": NOBODY_BUT_CURRENT,
  "moveRequest.decide": OWNER_ONLY_WRITE,
  "moveOut.create": NOBODY_BUT_CURRENT,
  "moveOut.withdraw": NOBODY_BUT_CURRENT,
  "moveOut.confirm": OWNER_ONLY_WRITE,
  "moveOut.cancel": OWNER_ONLY_WRITE,
  "board.post": { owner: "YYNNN", caretaker: "YNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
  "broadcast.send": { owner: "YYNNN", caretaker: "YNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
  "payment.recordCash": { owner: "YYNNN", caretaker: "YNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
  "profile.update": EVERYONE_OWN,
  "notification.read": EVERYONE_OWN,
  "org.switch": EVERYONE_OWN,
};

type Overrides = Partial<Record<Action, Partial<Record<Persona, string>>>>;

/** With every toggle off, only these cells change. */
const TOGGLES_OFF: Overrides = {
  "board.post": { caretaker: "NNNNN" },
  "broadcast.send": { caretaker: "NNNNN" },
  "payment.recordCash": { caretaker: "NNNNN" },
};

/** For someone else's thing, or no target at all, only these cells change. */
const NOT_MINE: Overrides = {
  "room.read": { current: "NNNNN", upcoming: "NNNNN" },
  "occupant.read": { current: "NNNNN", upcoming: "NNNNN" },
  "occupant.readEmergency": { current: "NNNNN", upcoming: "NNNNN" },
  "check.read": { current: "NNNNN", upcoming: "NNNNN" },
  "moveRequest.withdraw": { current: "NNNNN" },
  "moveOut.withdraw": { current: "NNNNN" },
  "profile.update": { owner: "NNNNN", caretaker: "NNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
  "notification.read": { owner: "NNNNN", caretaker: "NNNNN", current: "NNNNN", upcoming: "NNNNN", former: "NNNNN" },
};

/** A confirmed notice: only the tenant's withdraw changes. */
const CONFIRMED: Overrides = {
  "moveOut.withdraw": { current: "NNNNN" },
};

const KOS = { own: "kos_own", unassigned: "kos_unassigned", archived: "kos_archived", otherOrg: "kos_other_org" };
const ME = "member_1";
const ROOM = { mine: "room_own", others: "room_other" };

const TARGET: Record<TargetCase, Target | undefined> = {
  mine: { roomId: ROOM.mine, memberId: ME, occupantIds: ["member_roommate", ME], noticeStatus: "sent" },
  others: { roomId: ROOM.others, memberId: "member_2", occupantIds: ["member_2"], noticeStatus: "sent" },
  confirmed: { roomId: ROOM.mine, memberId: ME, occupantIds: [ME], noticeStatus: "confirmed" },
  none: undefined,
};

function kosRow(archived: boolean, togglesOn: boolean): ActorKos {
  return {
    archived,
    caretakerCanPost: togglesOn,
    caretakerCanBroadcast: togglesOn,
    caretakerCanRecordCash: togglesOn,
  };
}

/**
 * The actor for a persona. The kos map holds more than requireMember() would
 * load on purpose: the unassigned kos for caretakers and tenants, and the
 * archived one for caretakers. That way these tests prove can() checks
 * assignment and tenancy, not just whether a kos is in the map.
 */
function actorFor(persona: Persona, column: Column, togglesOn: boolean): Actor {
  const home = column === "archived" ? KOS.archived : KOS.own;
  const tenant = persona === "current" || persona === "upcoming" || persona === "former";
  return {
    userId: "user_1",
    orgId: "org_1",
    memberId: ME,
    role: tenant ? "tenant" : persona,
    isDemo: false,
    caretakerKosIds: persona === "caretaker" ? [KOS.own, KOS.archived] : [],
    tenantState: tenant ? persona : null,
    tenantKosId: tenant ? home : null,
    tenantRoomId: persona === "current" || persona === "upcoming" ? ROOM.mine : null,
    tenancyId: tenant ? "stay_1" : null,
    accessUntil: persona === "former" ? "2027-04-01" : null,
    ownerName: "Ibu Sari",
    kos: {
      [KOS.own]: kosRow(false, togglesOn),
      [KOS.unassigned]: kosRow(false, togglesOn),
      [KOS.archived]: kosRow(true, togglesOn),
    },
  };
}

function kosIdFor(column: Column): string | undefined {
  return column === "none" ? undefined : KOS[column];
}

function expectedRow(action: Action, persona: Persona, togglesOn: boolean, target: TargetCase): string {
  const layers: Overrides[] = [];
  if (target === "others" || target === "none") layers.push(NOT_MINE);
  if (target === "confirmed") layers.push(CONFIRMED);
  if (!togglesOn) layers.push(TOGGLES_OFF);
  for (const layer of layers) {
    const row = layer[action]?.[persona];
    if (row) return row;
  }
  return EXPECTED[action][persona];
}

const cases = [true, false].flatMap((togglesOn) =>
  TARGETS.flatMap((target) =>
    ACTIONS.flatMap((action) =>
      PERSONAS.flatMap((persona) => {
        const row = expectedRow(action, persona, togglesOn, target);
        return COLUMNS.map((column, i) => ({ togglesOn, target, action, persona, column, allowed: row[i] === "Y" }));
      }),
    ),
  ),
);

describe("can()", () => {
  it.each(cases)(
    "$persona $action on $column kos, target $target (toggles on: $togglesOn) → $allowed",
    ({ togglesOn, target, action, persona, column, allowed }) => {
      expect(can(actorFor(persona, column, togglesOn), action, kosIdFor(column), TARGET[target])).toBe(allowed);
    },
  );

  it("has a row for every action and persona, five columns each", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...ACTIONS].sort());
    for (const action of ACTIONS) {
      for (const persona of PERSONAS) expect(EXPECTED[action][persona]).toMatch(/^[YN]{5}$/);
    }
  });

  it("gives a caretaker with no assignments only their own profile and notifications", () => {
    const actor = { ...actorFor("caretaker", "own", true), caretakerKosIds: [] };
    for (const action of ACTIONS) {
      const expected = action === "org.switch" || action === "profile.update" || action === "notification.read";
      expect(can(actor, action, KOS.own, TARGET.mine), action).toBe(expected);
    }
  });

  it("refuses a tenant with no standing", () => {
    const actor = { ...actorFor("current", "own", true), tenantState: null };
    expect(can(actor, "kos.read", KOS.own)).toBe(false);
    expect(can(actor, "room.read", KOS.own, TARGET.mine)).toBe(false);
  });

  it("refuses a tenant's own room id under another kos", () => {
    const actor = actorFor("current", "own", true);
    expect(can(actor, "room.read", KOS.unassigned, TARGET.mine)).toBe(false);
    expect(can(actor, "occupant.read", KOS.unassigned, TARGET.mine)).toBe(false);
  });

  it("lets a tenant read the checks of a stay they lived in, not of the room's next stay", () => {
    const actor = actorFor("current", "own", true);
    expect(can(actor, "check.read", KOS.own, { roomId: ROOM.mine, occupantIds: ["member_next"] })).toBe(false);
    expect(can(actor, "check.read", KOS.own, { roomId: ROOM.others, occupantIds: [ME] })).toBe(true);
  });

  it("lets a tenant withdraw only a notice that's still sent", () => {
    const actor = actorFor("current", "own", true);
    for (const status of ["confirmed", "withdrawn", "cancelled"] as const) {
      expect(can(actor, "moveOut.withdraw", KOS.own, { memberId: ME, noticeStatus: status })).toBe(false);
    }
    expect(can(actor, "moveOut.withdraw", KOS.own, { memberId: ME })).toBe(false);
  });

  it("is not fooled by kos ids that are object keys", () => {
    const actor = actorFor("owner", "own", true);
    expect(can(actor, "kos.read", "constructor")).toBe(false);
    expect(can(actor, "kos.read", "__proto__")).toBe(false);
  });
});
