import { type IsoDate, startOfDayIn } from "@/lib/dates";
import { rupiah } from "@/i18n/format";
import { generateInviteCode } from "../invites/code";
import { newId } from "../db/id";
import {
  caretakerAssignment,
  conditionCheck,
  conditionItem,
  DEFAULT_CHECK_AREAS,
  inviteCode,
  kos,
  memberProfile,
  moveOutNotice,
  moveRequest,
  notification,
  occupancy,
  room,
  roomType,
  tenancy,
  tenancyRent,
} from "../db/schema/huni";
import type { Notice } from "../notifications/notify";
import { type DemoFixture, type FixtureDay, type FixtureKos, fixtureDate } from "./fixture";
import { seedPhotoPath } from "./seed-photos";

type Insert<T extends { $inferInsert: unknown }> = T["$inferInsert"];

export type DemoRole = "owner" | "caretaker" | "tenant";

export type DemoPerson = {
  name: string;
  role: DemoRole;
  /** Set on the three people the "Try the demo" rows sign in as. */
  signsInAs?: DemoRole;
  userId: string;
  memberId: string;
};

/** What a profile gets on top of the name the member trigger copies. */
export type DemoProfile = Pick<Insert<typeof memberProfile>, "memberId" | "phone" | "emergencyName" | "emergencyRelation" | "emergencyPhone">;

export type DemoRows = {
  people: DemoPerson[];
  profiles: DemoProfile[];
  kos: Insert<typeof kos>[];
  roomTypes: Insert<typeof roomType>[];
  rooms: Insert<typeof room>[];
  caretakerAssignments: Insert<typeof caretakerAssignment>[];
  tenancies: Insert<typeof tenancy>[];
  rents: Insert<typeof tenancyRent>[];
  occupancies: Insert<typeof occupancy>[];
  moveOutNotices: Insert<typeof moveOutNotice>[];
  moveRequests: Insert<typeof moveRequest>[];
  inviteCodes: Insert<typeof inviteCode>[];
  checks: Insert<typeof conditionCheck>[];
  checkItems: Insert<typeof conditionItem>[];
  notifications: Insert<typeof notification>[];
};

/** Updates older than this are shown as read. */
const READ_AFTER_DAYS = 7;

/**
 * Every row of a demo org, with fresh ids, as if the owner, caretakers and
 * tenants had used the app: the same rows the writers would have left.
 */
export function buildDemoRows(fixture: DemoFixture, orgId: string, now: Date): DemoRows {
  const person = (name: string, role: DemoRole, signsInAs?: DemoRole): DemoPerson => ({
    name,
    role,
    signsInAs,
    userId: newId(),
    memberId: newId(),
  });
  const owner = person(fixture.owner.name, "owner", "owner");
  const caretakers = fixture.caretakers.map((c, i) => person(c.name, "caretaker", i === 0 ? "caretaker" : undefined));
  const tenants = fixture.tenants.map((t) => person(t.name, "tenant", t.name === fixture.featuredTenant ? "tenant" : undefined));
  const people = [owner, ...caretakers, ...tenants];
  const tenantNamed = new Map(tenants.map((t) => [t.name, t]));
  const memberOf = (name: string) => {
    const found = tenantNamed.get(name);
    if (!found) throw new Error(`The demo fixture names a tenant it doesn't have: ${name}`);
    return found.memberId;
  };

  const profiles: DemoProfile[] = [
    { memberId: owner.memberId, phone: fixture.owner.phone },
    ...fixture.caretakers.map((c, i) => ({ memberId: caretakers[i]!.memberId, phone: c.phone })),
    ...fixture.tenants.map((t) => ({
      memberId: memberOf(t.name),
      phone: t.phone,
      emergencyName: t.emergency?.name ?? null,
      emergencyRelation: t.emergency?.relation ?? null,
      emergencyPhone: t.emergency?.phone ?? null,
    })),
  ];

  const kosRows = fixture.kos.map((k) => ({ fixture: k, id: newId() }));
  const zoneOf = (k: FixtureKos) => k.timezone;
  const day = (d: FixtureDay, k: FixtureKos): IsoDate => fixtureDate(d, now, zoneOf(k));
  /** An instant on a past day in the kos, never later than now. */
  const at = (date: IsoDate, k: FixtureKos, hour: number): Date =>
    new Date(Math.min(startOfDayIn(date, zoneOf(k)).getTime() + hour * 3_600_000, now.getTime()));

  const change = fixture.priceChange;
  const roomTypes = kosRows.flatMap((k, kosIndex) =>
    fixture.roomTypes.map((t) => ({
      key: `${kosIndex}:${t.name}`,
      // The price a stay that started before the change pays.
      startPrice: t.price,
      row: {
        id: newId(),
        orgId,
        kosId: k.id,
        name: t.name,
        sizeLabel: t.sizeLabel,
        maxOccupants: t.maxOccupants,
        facilities: t.facilities,
        // New tenants pay a changed price at once.
        price: rupiah(change.kos === kosIndex && change.type === t.name ? change.price : t.price),
      } satisfies Insert<typeof roomType>,
    })),
  );
  const typeOf = new Map(roomTypes.map((t) => [t.key, t]));

  const rooms = kosRows.flatMap((k, kosIndex) =>
    k.fixture.rooms.map((r) => ({
      fixture: r,
      kos: k,
      kosIndex,
      type: typeOf.get(`${kosIndex}:${r.type}`)!,
      row: {
        id: newId(),
        orgId,
        kosId: k.id,
        roomTypeId: typeOf.get(`${kosIndex}:${r.type}`)!.row.id,
        name: r.name,
        groupLabel: r.floor,
        status: r.status,
        rentOverride: r.rentOverride === undefined ? null : rupiah(r.rentOverride),
      } satisfies Insert<typeof room>,
    })),
  );
  const roomIn = (kosIndex: number, name: string) => {
    const found = rooms.find((r) => r.kosIndex === kosIndex && r.fixture.name === name);
    if (!found) throw new Error(`The demo fixture names a room it doesn't have: ${name}`);
    return found;
  };

  const caretakerAssignments = fixture.caretakers.map((c, i) => ({
    id: newId(),
    orgId,
    memberId: caretakers[i]!.memberId,
    kosId: kosRows[c.kos]!.id,
    // Without this, Today would welcome them as added today.
    createdAt: at(day(c.since, kosRows[c.kos]!.fixture), kosRows[c.kos]!.fixture, 15),
  }));

  const tenancies: Insert<typeof tenancy>[] = [];
  const rents: Insert<typeof tenancyRent>[] = [];
  const occupancies: Array<Insert<typeof occupancy> & { id: string; startsOn: IsoDate; endsOn: IsoDate | null }> = [];
  const stays: Array<{ tenancyId: string; room: (typeof rooms)[number]; endsOn: IsoDate | null }> = [];
  for (const r of rooms) {
    for (const stay of r.fixture.stays ?? []) {
      const tenancyId = newId();
      const members = stay.map((o) => ({
        memberId: memberOf(o.tenant),
        startsOn: day(o.from, r.kos.fixture),
        endsOn: o.until ? day(o.until, r.kos.fixture) : null,
      }));
      const startsOn = members[0]!.startsOn;
      const endsOn = members.every((m) => m.endsOn) ? members.map((m) => m.endsOn!).sort().at(-1)! : null;
      tenancies.push({ id: tenancyId, orgId, roomId: r.row.id, startsOn, endsOn });
      rents.push({ orgId, tenancyId, amount: rupiah(r.fixture.rentOverride ?? r.type.startPrice), fromDate: startsOn, reason: "start" });
      for (const m of members) occupancies.push({ id: newId(), orgId, roomId: r.row.id, tenancyId, ...m });
      stays.push({ tenancyId, room: r, endsOn });
    }
  }
  const occupancyOf = (tenant: string) => occupancies.find((o) => o.memberId === memberOf(tenant))!;
  const roomOfOccupancy = (o: { roomId: string }) => rooms.find((r) => r.row.id === o.roomId)!;

  const notices: Array<Notice & { at: Date }> = [];

  // The price change, as changeRoomTypePrice() leaves it.
  const changeKos = kosRows[change.kos]!.fixture;
  const changeFrom = day("first-of-next-month", changeKos);
  const changedAt = at(day(change.decided, changeKos), changeKos, 9);
  for (const s of stays) {
    const r = s.room;
    if (r.kosIndex !== change.kos || r.fixture.type !== change.type || r.fixture.rentOverride !== undefined) continue;
    if (s.endsOn !== null && s.endsOn < changeFrom) continue;
    rents.push({
      orgId,
      tenancyId: s.tenancyId,
      amount: rupiah(change.price),
      fromDate: changeFrom,
      reason: "price_change",
      createdBy: owner.memberId,
      createdAt: changedAt,
    });
    for (const o of occupancies.filter((o) => o.tenancyId === s.tenancyId && (o.endsOn === null || o.endsOn >= changeFrom))) {
      notices.push({
        kind: "price.changed",
        memberId: o.memberId,
        kosId: r.kos.id,
        params: { tenancyId: s.tenancyId, roomId: r.row.id, amount: rupiah(change.price), fromDate: changeFrom },
        at: changedAt,
      });
    }
  }

  for (const joined of fixture.joinedWithCode) {
    const occ = occupancyOf(joined.tenant);
    const r = roomOfOccupancy(occ);
    notices.push({
      kind: "tenant.joined",
      memberId: owner.memberId,
      kosId: r.kos.id,
      params: { memberId: occ.memberId, roomId: r.row.id },
      at: at(day(joined.on, r.kos.fixture), r.kos.fixture, 8),
    });
  }
  fixture.caretakers.forEach((c, i) => {
    if (!c.withCode) return;
    const k = kosRows[c.kos]!;
    notices.push({
      kind: "caretaker.joined",
      memberId: owner.memberId,
      kosId: k.id,
      params: { memberId: caretakers[i]!.memberId },
      at: at(day(c.since, k.fixture), k.fixture, 15),
    });
  });

  const notice = fixture.moveOutNotice;
  const noticeOcc = occupancyOf(notice.tenant);
  const noticeRoom = roomOfOccupancy(noticeOcc);
  const noticeSent = at(day(notice.sent, noticeRoom.kos.fixture), noticeRoom.kos.fixture, 19);
  const noticeRow = {
    id: newId(),
    orgId,
    memberId: noticeOcc.memberId,
    occupancyId: noticeOcc.id,
    lastDay: day(notice.lastDay, noticeRoom.kos.fixture),
    reason: notice.reason,
    status: "sent" as const,
    createdAt: noticeSent,
    updatedAt: noticeSent,
  };
  notices.push({
    kind: "moveOut.sent",
    memberId: owner.memberId,
    kosId: noticeRoom.kos.id,
    params: { noticeId: noticeRow.id, memberId: noticeOcc.memberId, lastDay: noticeRow.lastDay },
    at: noticeSent,
  });

  const positions = new Map<string, number>();
  const moveRequests = fixture.moveRequests.map((req) => {
    // The request was sent from the room the tenant lives in now.
    const occ = occupancies.find((o) => o.memberId === memberOf(req.tenant) && o.endsOn === null)!;
    const from = roomOfOccupancy(occ);
    const to = roomIn(from.kosIndex, req.to);
    const position = (positions.get(to.row.id) ?? 0) + 1;
    positions.set(to.row.id, position);
    const sentAt = at(day(req.sent, from.kos.fixture), from.kos.fixture, 20);
    const decidedAt = req.decided ? at(day(req.decided, from.kos.fixture), from.kos.fixture, 10) : null;
    const row = {
      id: newId(),
      orgId,
      kosId: from.kos.id,
      memberId: occ.memberId,
      fromRoomId: from.row.id,
      toRoomId: to.row.id,
      status: req.status,
      position,
      decidedBy: decidedAt ? owner.memberId : null,
      decidedAt,
      createdAt: sentAt,
      updatedAt: decidedAt ?? sentAt,
    } satisfies Insert<typeof moveRequest>;
    if (decidedAt && req.status === "declined") {
      notices.push({
        kind: "moveRequest.decided",
        memberId: occ.memberId,
        kosId: from.kos.id,
        params: { requestId: row.id, toRoomId: to.row.id, outcome: "declined", moveOn: null },
        at: decidedAt,
      });
    }
    return row;
  });

  const code = fixture.openCode;
  const codeKos = kosRows[code.kos]!;
  const codeMade = at(day(code.created, codeKos.fixture), codeKos.fixture, 11);
  const inviteCodes = [
    {
      orgId,
      kind: "tenant" as const,
      code: generateInviteCode(codeKos.fixture.name),
      kosId: codeKos.id,
      roomId: roomIn(code.kos, code.room).row.id,
      moveInOn: day(code.moveIn, codeKos.fixture),
      createdBy: owner.memberId,
      expiresAt: new Date(codeMade.getTime() + 7 * 86_400_000),
      createdAt: codeMade,
      updatedAt: codeMade,
    },
  ];

  const checks: Insert<typeof conditionCheck>[] = [];
  const checkItems: Insert<typeof conditionItem>[] = [];
  for (const c of fixture.checks) {
    const occ = occupancyOf(c.tenant);
    const r = roomOfOccupancy(occ);
    const checkDay = c.kind === "move_in" ? occ.startsOn : occ.endsOn;
    if (!checkDay) throw new Error(`A move-out check for ${c.tenant}, who hasn't moved out`);
    const doneAt = at(checkDay, r.kos.fixture, c.kind === "move_in" ? 10 : 11);
    const caretaker = fixture.caretakers.findIndex((ct) => ct.kos === r.kosIndex);
    const checkIn = fixture.checks.find((other) => other.tenant === c.tenant && other.kind === "move_in");
    const id = newId();
    checks.push({
      id,
      orgId,
      roomId: r.row.id,
      tenancyId: occ.tenancyId,
      occupancyId: occ.id,
      kind: c.kind,
      keysCount: c.keys,
      // As startCheck() does: a move-out counts against the keys handed over at move-in.
      keysTotal: c.kind === "move_out" ? (checkIn?.keys ?? null) : null,
      doneBy: caretaker >= 0 ? caretakers[caretaker]!.memberId : owner.memberId,
      doneAt,
      createdAt: doneAt,
      updatedAt: doneAt,
    });
    for (const area of DEFAULT_CHECK_AREAS) {
      const item = c.items?.[area];
      checkItems.push({
        orgId,
        checkId: id,
        area,
        note: item?.note ?? null,
        flagged: item?.flagged ?? false,
        photoPath: c.photos ? seedPhotoPath(area) : null,
        createdAt: doneAt,
        updatedAt: doneAt,
      });
    }
  }

  const readBefore = now.getTime() - READ_AFTER_DAYS * 86_400_000;
  const notifications = notices.map((n) => ({
    orgId,
    memberId: n.memberId,
    kosId: n.kosId,
    kind: n.kind,
    params: n.params as Record<string, string | number | boolean | null>,
    readAt: n.at.getTime() < readBefore ? new Date(n.at.getTime() + 2 * 3_600_000) : null,
    createdAt: n.at,
    updatedAt: n.at,
  }));

  return {
    people,
    profiles,
    kos: kosRows.map((k) => ({ id: k.id, orgId, name: k.fixture.name, address: k.fixture.address, timezone: k.fixture.timezone })),
    roomTypes: roomTypes.map((t) => t.row),
    rooms: rooms.map((r) => r.row),
    caretakerAssignments,
    tenancies,
    rents,
    occupancies,
    moveOutNotices: [noticeRow],
    moveRequests,
    inviteCodes,
    checks,
    checkItems,
    notifications,
  };
}
