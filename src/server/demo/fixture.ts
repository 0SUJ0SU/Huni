/**
 * The demo seed (spec section 11): plain data, no ids, dates relative to "now".
 * clone.ts turns it into rows with fresh ids. Each later phase adds to it.
 *
 * Phase 0: owner Ibu Sari with one org and two kos in WIB, about twelve rooms
 * per kos over two floors in mixed statuses, caretaker Pak Joko assigned to the
 * first kos, tenant Rani in 7B of the first kos, and a tenant in every other
 * occupied room.
 */

export type FixtureRoomStatus = "vacant" | "occupied" | "reserved" | "maintenance";

export type FixtureRoom = {
  name: string;
  floor: string;
  status: FixtureRoomStatus;
  /** Index into `tenants` for occupied rooms. */
  tenant?: number;
};

export type FixtureKos = {
  name: string;
  address: string;
  timezone: "Asia/Jakarta";
  rooms: FixtureRoom[];
};

export type FixtureTenant = {
  name: string;
  /** Moved in this many months before today. */
  monthsAgo: number;
};

export type DemoFixture = {
  org: { name: string };
  owner: { name: string };
  caretaker: { name: string; /** Index into `kos`. */ kos: number };
  /** The tenant the "Try the demo as tenant" row signs in as: Rani. */
  featuredTenant: number;
  kos: FixtureKos[];
  tenants: FixtureTenant[];
};

const FLOOR_1 = "Floor 1";
const FLOOR_2 = "Floor 2";

function rooms(statuses: Array<[name: string, floor: string, status: FixtureRoomStatus]>, firstTenant: number): FixtureRoom[] {
  let next = firstTenant;
  return statuses.map(([name, floor, status]) =>
    status === "occupied" ? { name, floor, status, tenant: next++ } : { name, floor, status },
  );
}

const TENANTS: FixtureTenant[] = [
  // Kos Anggrek. Rani first: she lives in 7B.
  { name: "Rani Pratiwi", monthsAgo: 8 },
  { name: "Dewi Lestari", monthsAgo: 14 },
  { name: "Agus Setiawan", monthsAgo: 3 },
  { name: "Putri Maharani", monthsAgo: 20 },
  { name: "Bayu Nugroho", monthsAgo: 6 },
  { name: "Sinta Anggraini", monthsAgo: 11 },
  { name: "Fajar Hidayat", monthsAgo: 2 },
  { name: "Nadia Safitri", monthsAgo: 9 },
  // Kos Melati.
  { name: "Rizky Ramadhan", monthsAgo: 5 },
  { name: "Ayu Kartika", monthsAgo: 16 },
  { name: "Dimas Saputra", monthsAgo: 1 },
  { name: "Intan Permata", monthsAgo: 12 },
  { name: "Yoga Pratama", monthsAgo: 7 },
  { name: "Laras Wulandari", monthsAgo: 4 },
  { name: "Hendra Gunawan", monthsAgo: 18 },
  { name: "Citra Purnama", monthsAgo: 10 },
];

export const demoFixture: DemoFixture = {
  org: { name: "Kos Ibu Sari" },
  owner: { name: "Ibu Sari" },
  caretaker: { name: "Pak Joko", kos: 0 },
  featuredTenant: 0,
  tenants: TENANTS,
  kos: [
    {
      name: "Kos Anggrek",
      address: "Jl. Kaliurang Km 5 No. 12\nSleman, Yogyakarta",
      timezone: "Asia/Jakarta",
      rooms: [
        // 7B comes first among the occupied rooms so Rani (tenant 0) gets it.
        ...rooms([["7B", FLOOR_2, "occupied"]], 0),
        ...rooms(
          [
            ["1A", FLOOR_1, "occupied"],
            ["1B", FLOOR_1, "vacant"],
            ["2A", FLOOR_1, "occupied"],
            ["2B", FLOOR_1, "occupied"],
            ["3A", FLOOR_1, "maintenance"],
            ["3B", FLOOR_1, "occupied"],
            ["7A", FLOOR_2, "occupied"],
            ["8A", FLOOR_2, "reserved"],
            ["8B", FLOOR_2, "occupied"],
            ["9A", FLOOR_2, "occupied"],
            ["9B", FLOOR_2, "vacant"],
          ],
          1,
        ),
      ],
    },
    {
      name: "Kos Melati",
      address: "Jl. Gejayan No. 27\nDepok, Sleman, Yogyakarta",
      timezone: "Asia/Jakarta",
      rooms: rooms(
        [
          ["1A", FLOOR_1, "occupied"],
          ["1B", FLOOR_1, "occupied"],
          ["1C", FLOOR_1, "vacant"],
          ["2A", FLOOR_1, "occupied"],
          ["2B", FLOOR_1, "reserved"],
          ["2C", FLOOR_1, "occupied"],
          ["5A", FLOOR_2, "occupied"],
          ["5B", FLOOR_2, "maintenance"],
          ["5C", FLOOR_2, "occupied"],
          ["6A", FLOOR_2, "occupied"],
          ["6B", FLOOR_2, "occupied"],
          ["6C", FLOOR_2, "vacant"],
        ],
        8,
      ),
    },
  ],
};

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
