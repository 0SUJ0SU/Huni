/**
 * The demo seed: plain data, no ids, dates relative to "now".
 * clone.ts turns it into rows with fresh ids. Each later phase adds to it.
 *
 * Phase 0: owner Ibu Sari with one org and two kos in WIB, rooms over two
 * floors in mixed statuses, caretaker Pak Joko on the first kos, tenant Rani in
 * 7B of the first kos.
 *
 * Phase 1: room types, a corner room with its own rent, a Deluxe price change,
 * phones and Rani's emergency contact, Ayu sharing 7B, Budi's move-out notice,
 * a move-in today, an open code, a pending move request and a waitlist, Dewi
 * moved out with both condition checks, Bu Ani on the second kos, photos on
 * 7B's move-in check, and Updates.
 */
import type { DEFAULT_CHECK_AREAS, FacilityKey, ManualRoomStatus } from "../db/schema/huni";
import { addDays, firstOfNextMonth, type IsoDate, todayIn } from "@/lib/dates";

/** A day relative to today in the kos. */
export type FixtureDay =
  | { monthsAgo: number }
  | { daysAgo: number }
  | { daysAhead: number }
  /** The 1st of this month, or of last month while this month's is under a week old. */
  | "first-of-month"
  | "first-of-next-month";

export type RoomTypeName = "Standard" | "Deluxe" | "Deluxe plus";

export type FixtureRoomType = {
  name: RoomTypeName;
  sizeLabel: string;
  maxOccupants: 1 | 2;
  facilities: FacilityKey[];
  price: number;
};

export type FixtureOccupant = { tenant: string; from: FixtureDay; until?: FixtureDay };

/** One stay in a room. The first occupant starts it, and it ends when the last one leaves. */
export type FixtureStay = FixtureOccupant[];

export type FixtureRoom = {
  name: string;
  floor: string;
  type: RoomTypeName;
  /** The owner's setting. A room with a current stay shows as occupied. */
  status: ManualRoomStatus;
  rentOverride?: number;
  stays?: FixtureStay[];
};

export type FixtureKos = {
  name: string;
  address: string;
  timezone: "Asia/Jakarta";
  rooms: FixtureRoom[];
};

export type FixtureTenant = {
  name: string;
  phone: string;
  emergency?: { name: string; relation: string; phone: string };
};

export type FixtureCaretaker = {
  name: string;
  phone: string;
  /** Index into `kos`. */
  kos: number;
  /** When they were given the kos. */
  since: FixtureDay;
  /** They joined with a code that day, and the owner has an Update for it. Pak Joko predates Updates. */
  withCode?: boolean;
};

export type DefaultCheckArea = (typeof DEFAULT_CHECK_AREAS)[number];

export type FixtureCheckItem = { note?: string; flagged?: boolean };

export type FixtureCheck = {
  /** The tenant whose stay it's for. Done on the occupancy's first or last day. */
  tenant: string;
  kind: "move_in" | "move_out";
  keys: number;
  items?: Partial<Record<DefaultCheckArea, FixtureCheckItem>>;
  /** Each area's photo is the shared seed photo for that area. */
  photos?: boolean;
};

export type FixtureMoveRequest = {
  tenant: string;
  to: string;
  status: "pending" | "waiting" | "declined";
  sent: FixtureDay;
  decided?: FixtureDay;
};

export type DemoFixture = {
  org: { name: string };
  owner: { name: string; phone: string };
  /** The first one is who "Try the demo as caretaker" signs in as. */
  caretakers: FixtureCaretaker[];
  /** The tenant the "Try the demo as tenant" row signs in as: Rani. */
  featuredTenant: string;
  roomTypes: FixtureRoomType[];
  kos: FixtureKos[];
  tenants: FixtureTenant[];
  /** New tenants pay it at once. Current tenants from the 1st of next month, each with `price.changed`. */
  priceChange: { kos: number; type: RoomTypeName; price: number; decided: FixtureDay };
  /** Tenants who joined with a code, for the owner's `tenant.joined` Updates. */
  joinedWithCode: Array<{ tenant: string; on: FixtureDay }>;
  moveOutNotice: { tenant: string; sent: FixtureDay; lastDay: FixtureDay; reason: "finished_studies" };
  moveRequests: FixtureMoveRequest[];
  openCode: { kos: number; room: string; moveIn: FixtureDay; created: FixtureDay };
  checks: FixtureCheck[];
};

const FLOOR_1 = "Floor 1";
const FLOOR_2 = "Floor 2";

const live = (tenant: string, monthsAgo: number): FixtureStay[] => [[{ tenant, from: { monthsAgo } }]];

export const demoFixture: DemoFixture = {
  org: { name: "Kos Ibu Sari" },
  owner: { name: "Ibu Sari", phone: "+6281227750118" },
  caretakers: [
    { name: "Pak Joko", phone: "+6285643021187", kos: 0, since: { monthsAgo: 20 } },
    { name: "Bu Ani", phone: "+6281392264405", kos: 1, since: { monthsAgo: 2 }, withCode: true },
  ],
  featuredTenant: "Rani Pratiwi",
  roomTypes: [
    { name: "Standard", sizeLabel: "3 × 3 m", maxOccupants: 1, facilities: ["bed", "wardrobe", "desk", "fan", "window"], price: 1_350_000 },
    {
      name: "Deluxe",
      sizeLabel: "3 × 4 m",
      maxOccupants: 2,
      facilities: ["bed", "wardrobe", "desk", "ac", "own_bathroom", "window"],
      price: 1_750_000,
    },
    {
      name: "Deluxe plus",
      sizeLabel: "4 × 4 m",
      maxOccupants: 2,
      facilities: ["bed", "wardrobe", "desk", "ac", "own_bathroom", "water_heater", "window"],
      price: 2_100_000,
    },
  ],
  tenants: [
    { name: "Rani Pratiwi", phone: "+6281328840571", emergency: { name: "Ibu Wati", relation: "Mother", phone: "+6281225563019" } },
    { name: "Ayu Kartika", phone: "+6285727719342" },
    { name: "Budi Santoso", phone: "+6281904438126" },
    { name: "Dewi Lestari", phone: "+6282137765084" },
    { name: "Wulan Sari", phone: "+6289630152247" },
    { name: "Agus Setiawan", phone: "+6281575508913" },
    { name: "Putri Maharani", phone: "+6285290047631" },
    { name: "Bayu Nugroho", phone: "+6281802296475" },
    { name: "Sinta Anggraini", phone: "+6287838125509" },
    { name: "Fajar Hidayat", phone: "+6281229906843" },
    { name: "Nadia Safitri", phone: "+6285741183206" },
    { name: "Eko Prasetyo", phone: "+6281326674098" },
    { name: "Rizky Ramadhan", phone: "+6289520338714" },
    { name: "Arif Wibowo", phone: "+6281390415562" },
    { name: "Dimas Saputra", phone: "+6285876620439" },
    { name: "Intan Permata", phone: "+6282227194850" },
    { name: "Yoga Pratama", phone: "+6281567703218" },
    { name: "Laras Wulandari", phone: "+6285601937725" },
    { name: "Hendra Gunawan", phone: "+6281931582064" },
    { name: "Citra Purnama", phone: "+6287739046613" },
  ],
  kos: [
    {
      name: "Kos Anggrek",
      address: "Jl. Kaliurang Km 5 No. 12\nSleman, Yogyakarta",
      timezone: "Asia/Jakarta",
      rooms: [
        { name: "1A", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Putri Maharani", 20) },
        {
          name: "1B",
          floor: FLOOR_1,
          type: "Standard",
          status: "vacant",
          stays: [
            [{ tenant: "Dewi Lestari", from: { monthsAgo: 14 }, until: { daysAgo: 20 } }],
            [{ tenant: "Wulan Sari", from: { daysAgo: 0 } }],
          ],
        },
        { name: "2A", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Agus Setiawan", 3) },
        { name: "2B", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Bayu Nugroho", 6) },
        { name: "2C", floor: FLOOR_1, type: "Standard", status: "vacant" },
        { name: "2D", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Budi Santoso", 10) },
        { name: "3A", floor: FLOOR_1, type: "Standard", status: "maintenance" },
        { name: "3B", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Sinta Anggraini", 11) },
        { name: "7A", floor: FLOOR_2, type: "Deluxe plus", status: "vacant", stays: live("Fajar Hidayat", 2) },
        {
          name: "7B",
          floor: FLOOR_2,
          type: "Deluxe",
          status: "vacant",
          stays: [
            [
              { tenant: "Rani Pratiwi", from: { monthsAgo: 8 } },
              { tenant: "Ayu Kartika", from: "first-of-month" },
            ],
          ],
        },
        { name: "8A", floor: FLOOR_2, type: "Deluxe", status: "reserved" },
        { name: "8B", floor: FLOOR_2, type: "Deluxe", status: "vacant", stays: live("Nadia Safitri", 9) },
        // The corner room: bigger windows, its own rent.
        { name: "9A", floor: FLOOR_2, type: "Deluxe", status: "vacant", rentOverride: 1_950_000, stays: live("Eko Prasetyo", 5) },
        { name: "9B", floor: FLOOR_2, type: "Deluxe", status: "vacant" },
      ],
    },
    {
      name: "Kos Melati",
      address: "Jl. Gejayan No. 27\nDepok, Sleman, Yogyakarta",
      timezone: "Asia/Jakarta",
      rooms: [
        { name: "1A", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Rizky Ramadhan", 5) },
        { name: "1B", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Arif Wibowo", 16) },
        { name: "1C", floor: FLOOR_1, type: "Standard", status: "vacant" },
        { name: "2A", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Dimas Saputra", 1) },
        { name: "2B", floor: FLOOR_1, type: "Standard", status: "reserved" },
        { name: "2C", floor: FLOOR_1, type: "Standard", status: "vacant", stays: live("Intan Permata", 12) },
        { name: "5A", floor: FLOOR_2, type: "Deluxe", status: "vacant", stays: live("Yoga Pratama", 7) },
        { name: "5B", floor: FLOOR_2, type: "Deluxe", status: "maintenance" },
        { name: "5C", floor: FLOOR_2, type: "Deluxe", status: "vacant", stays: live("Laras Wulandari", 4) },
        { name: "6A", floor: FLOOR_2, type: "Deluxe plus", status: "vacant", stays: live("Hendra Gunawan", 18) },
        { name: "6B", floor: FLOOR_2, type: "Deluxe plus", status: "vacant", stays: live("Citra Purnama", 10) },
        { name: "6C", floor: FLOOR_2, type: "Deluxe", status: "vacant" },
      ],
    },
  ],
  priceChange: { kos: 0, type: "Deluxe", price: 1_850_000, decided: { daysAgo: 2 } },
  joinedWithCode: [
    { tenant: "Ayu Kartika", on: "first-of-month" },
    { tenant: "Wulan Sari", on: { daysAgo: 3 } },
  ],
  // Sent with the 30 day notice period: the last day is 30 days after sending.
  moveOutNotice: { tenant: "Budi Santoso", sent: { daysAgo: 9 }, lastDay: { daysAhead: 21 }, reason: "finished_studies" },
  moveRequests: [
    { tenant: "Rani Pratiwi", to: "7A", status: "declined", sent: { daysAgo: 45 }, decided: { daysAgo: 43 } },
    { tenant: "Agus Setiawan", to: "2C", status: "pending", sent: { daysAgo: 1 } },
    { tenant: "Nadia Safitri", to: "2D", status: "waiting", sent: { daysAgo: 6 } },
    { tenant: "Sinta Anggraini", to: "2D", status: "waiting", sent: { daysAgo: 4 } },
  ],
  openCode: { kos: 0, room: "9B", moveIn: { daysAhead: 5 }, created: { daysAgo: 1 } },
  checks: [
    {
      tenant: "Rani Pratiwi",
      kind: "move_in",
      keys: 2,
      photos: true,
      items: { bathroom: { note: "Hairline crack in one floor tile by the door", flagged: true } },
    },
    { tenant: "Dewi Lestari", kind: "move_in", keys: 2 },
    {
      tenant: "Dewi Lestari",
      kind: "move_out",
      keys: 2,
      items: {
        wardrobe: { note: "Left door hinge is loose", flagged: true },
        bed: { note: "Clean, mattress fine" },
      },
    },
  ],
};

/** A fixture day as a date in `timeZone`. */
export function fixtureDate(day: FixtureDay, now: Date, timeZone: string): IsoDate {
  const today = todayIn(timeZone, now);
  if (day === "first-of-next-month") return firstOfNextMonth(today);
  if (day === "first-of-month") {
    const first = `${today.slice(0, 8)}01`;
    return addDays(today, -7) >= first ? first : `${addDays(first, -1).slice(0, 8)}01`;
  }
  if ("monthsAgo" in day) return monthsAgoInZone(now, day.monthsAgo, timeZone);
  if ("daysAgo" in day) return addDays(today, -day.daysAgo);
  return addDays(today, day.daysAhead);
}

/** Whether a room has a stay going on today. */
export function hasCurrentStay(room: FixtureRoom, now: Date, timeZone: string): boolean {
  const today = todayIn(timeZone, now);
  return (room.stays ?? []).some((stay) =>
    stay.some((o) => fixtureDate(o.from, now, timeZone) <= today && (!o.until || fixtureDate(o.until, now, timeZone) >= today)),
  );
}

/** `YYYY-MM-DD` for `monthsAgo` months before `now`, as a date in `timeZone`. */
export function monthsAgoInZone(now: Date, monthsAgo: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now)
    .reduce<Record<string, number>>((acc, p) => (p.type === "literal" ? acc : { ...acc, [p.type]: Number(p.value) }), {});
  const total = parts.year! * 12 + (parts.month! - 1) - monthsAgo;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  // Clamp the day: 31 March minus one month is 28 or 29 February.
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(parts.day!, lastDay);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
