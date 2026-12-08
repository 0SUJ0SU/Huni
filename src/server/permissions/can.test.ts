import { describe, expect, it } from "vitest";
import type { Role } from "../auth/roles";
import { ACTIONS, type Action } from "./actions";
import { type Actor, type ActorKos, can } from "./can";

/**
 * Role × action × kos × toggle matrix (spec section 7).
 *
 * Kos columns, from the actor's point of view:
 * - own: owner → a kos in their org; caretaker → an assigned kos; tenant → their kos
 * - unassigned: another kos in the same org (assigned to someone else, not their home)
 * - otherOrg: a kos from another org
 * - archived: their own kos, archived (for a caretaker: assigned, then archived)
 * - none: no kosId given
 *
 * Room cases: ownRoom (the tenant's own room), otherRoom (another room in the
 * same kos), noRoom (no roomId). Only a tenant's room.read looks at the room.
 */
const COLUMNS = ["own", "unassigned", "otherOrg", "archived", "none"] as const;
type Column = (typeof COLUMNS)[number];

const ROOM_CASES = ["ownRoom", "otherRoom", "noRoom"] as const;
type RoomCase = (typeof ROOM_CASES)[number];

/** One letter per column, in COLUMNS order: Y allowed, N refused. Toggles on, own room. */
const EXPECTED: Record<Action, Record<Role, string>> = {
  "kos.read": { owner: "YYNYN", caretaker: "YNNNN", tenant: "YNNYN" },
  "kos.create": { owner: "YYYYY", caretaker: "NNNNN", tenant: "NNNNN" },
  "kos.update": { owner: "YYNNN", caretaker: "NNNNN", tenant: "NNNNN" },
  "kos.archive": { owner: "YYNNN", caretaker: "NNNNN", tenant: "NNNNN" },
  "kos.settings.update": { owner: "YYNNN", caretaker: "NNNNN", tenant: "NNNNN" },
  "room.read": { owner: "YYNYN", caretaker: "YNNNN", tenant: "YNNYN" },
  "member.read": { owner: "YYNYN", caretaker: "YNNNN", tenant: "NNNNN" },
  "board.post": { owner: "YYNNN", caretaker: "YNNNN", tenant: "NNNNN" },
  "broadcast.send": { owner: "YYNNN", caretaker: "YNNNN", tenant: "NNNNN" },
  "payment.recordCash": { owner: "YYNNN", caretaker: "YNNNN", tenant: "NNNNN" },
  "org.switch": { owner: "YYYYY", caretaker: "YYYYY", tenant: "YYYYY" },
};

/** With every toggle off, only these cells change. */
const TOGGLES_OFF: Partial<Record<Action, Partial<Record<Role, string>>>> = {
  "board.post": { caretaker: "NNNNN" },
  "broadcast.send": { caretaker: "NNNNN" },
  "payment.recordCash": { caretaker: "NNNNN" },
};

/** For another room or no room, only these cells change. */
const OTHER_ROOM: Partial<Record<Action, Partial<Record<Role, string>>>> = {
  "room.read": { tenant: "NNNNN" },
};

const ROOM = { ownRoom: "room_own", otherRoom: "room_other", noRoom: undefined } satisfies Record<RoomCase, string | undefined>;

const KOS = { own: "kos_own", unassigned: "kos_unassigned", archived: "kos_archived", otherOrg: "kos_other_org" };

function kosRow(archived: boolean, togglesOn: boolean): ActorKos {
  return {
    archived,
    caretakerCanPost: togglesOn,
    caretakerCanBroadcast: togglesOn,
    caretakerCanRecordCash: togglesOn,
  };
}

/**
 * The actor for a role. The kos map deliberately holds more than requireMember()
 * would load (the unassigned kos for caretakers and tenants), so these tests
 * prove can() checks assignment and occupancy, not just map membership.
 */
function actorFor(role: Role, column: Column, togglesOn: boolean): Actor {
  const home = column === "archived" ? KOS.archived : KOS.own;
  return {
    userId: "user_1",
    orgId: "org_1",
    memberId: "member_1",
    role,
    isDemo: false,
    caretakerKosIds: role === "caretaker" ? [KOS.own, KOS.archived] : [],
    tenantKosId: role === "tenant" ? home : null,
    tenantRoomId: role === "tenant" ? ROOM.ownRoom : null,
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

const ROLES: Role[] = ["owner", "caretaker", "tenant"];

function expectedRow(action: Action, role: Role, togglesOn: boolean, roomCase: RoomCase): string {
  if (roomCase !== "ownRoom" && OTHER_ROOM[action]?.[role]) return OTHER_ROOM[action][role];
  if (!togglesOn && TOGGLES_OFF[action]?.[role]) return TOGGLES_OFF[action][role];
  return EXPECTED[action][role];
}

const cases = [true, false].flatMap((togglesOn) =>
  ROOM_CASES.flatMap((roomCase) =>
    ACTIONS.flatMap((action) =>
      ROLES.flatMap((role) => {
        const row = expectedRow(action, role, togglesOn, roomCase);
        return COLUMNS.map((column, i) => ({
          togglesOn,
          roomCase,
          action,
          role,
          column,
          allowed: row[i] === "Y",
        }));
      }),
    ),
  ),
);

describe("can()", () => {
  it.each(cases)(
    "$role $action on $column kos, $roomCase (toggles on: $togglesOn) → $allowed",
    ({ togglesOn, roomCase, action, role, column, allowed }) => {
      expect(can(actorFor(role, column, togglesOn), action, kosIdFor(column), ROOM[roomCase])).toBe(allowed);
    },
  );

  it("has a row for every action, five columns each", () => {
    for (const action of ACTIONS) {
      for (const role of ROLES) expect(EXPECTED[action][role]).toMatch(/^[YN]{5}$/);
    }
  });

  it("refuses a caretaker with no assignments, even on a loaded kos", () => {
    const actor = { ...actorFor("caretaker", "own", true), caretakerKosIds: [] };
    expect(can(actor, "kos.read", KOS.own)).toBe(false);
  });

  it("refuses a tenant with no current room", () => {
    const actor = { ...actorFor("tenant", "own", true), tenantKosId: null, tenantRoomId: null };
    expect(can(actor, "kos.read", KOS.own)).toBe(false);
    expect(can(actor, "room.read", KOS.own, ROOM.ownRoom)).toBe(false);
  });

  it("refuses a tenant's own room id under another kos", () => {
    const actor = actorFor("tenant", "own", true);
    expect(can(actor, "room.read", KOS.unassigned, ROOM.ownRoom)).toBe(false);
  });

  it("is not fooled by kos ids that are object keys", () => {
    const actor = actorFor("owner", "own", true);
    expect(can(actor, "kos.read", "constructor")).toBe(false);
    expect(can(actor, "kos.read", "__proto__")).toBe(false);
  });
});
