/**
 * Huni's org-owned tables.
 *
 * Every table here has org_id, created_at, updated_at, an index starting with
 * org_id, and the `org_isolation` RLS policy for app_user. FORCE ROW LEVEL
 * SECURITY and the grants live in the custom migration after the generated one.
 * The RLS meta-test fails if a table with org_id misses any of it.
 *
 * Every foreign key on the org chain cascades, so deleting an organization
 * deletes everything it owns. Foreign keys to a member from history tables
 * (occupancy, rent rows, invites, checks, move requests and notices) are the
 * exception. They're NO ACTION, deferred to commit (custom migrations 0002 and
 * 0006), so a member with history can only be deleted along with the whole
 * org. Outside org deletion, members are never deleted.
 *
 * Composite foreign keys with a third column carry the "same kos" and "same
 * room" rules: a room's type is in the room's kos, an occupancy's room is its
 * tenancy's room, and a check's occupancy belongs to its tenancy.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgPolicy,
  pgRole,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { Rupiah } from "@/i18n/format";
import { FACILITY_KEYS, type FacilityKey } from "../../../lib/facilities";
import { newId } from "../id";
import { member, organization } from "./auth";

/** Created by `pnpm db:setup-role`. Migrations only reference it. */
export const appUser = pgRole("app_user").existing();

const currentOrg = sql`nullif(current_setting('app.org_id', true), '')`;

/** No org context means no rows: not an error, and not everything. */
function orgIsolation() {
  return pgPolicy("org_isolation", {
    as: "permissive",
    for: "all",
    to: appUser,
    using: sql`org_id = ${currentOrg}`,
    withCheck: sql`org_id = ${currentOrg}`,
  });
}

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => newId());

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
};

export const kosTimezone = pgEnum("kos_timezone", ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"]);
/**
 * `occupied` stays in the enum because Postgres can't drop an enum value
 * safely. A check forbids it: since Phase 1 the column holds only the owner's
 * manual setting, and "occupied" is computed from stays by `roomStatus()`.
 */
export const roomStatus = pgEnum("room_status", ["vacant", "occupied", "reserved", "maintenance"]);
export type ManualRoomStatus = "vacant" | "reserved" | "maintenance";

/** Money columns: whole rupiah, bigint in number mode. */
const rupiahColumn = (name: string) => bigint(name, { mode: "number" }).$type<Rupiah>();

/** Prices and a room's own rent: above 0, at most Rp100.000.000. */
export const MAX_PRICE = 100_000_000;
const priceRange = (column: unknown) => sql`${column} > 0 and ${column} <= ${sql.raw(String(MAX_PRICE))}`;

export const kos = pgTable(
  "kos",
  {
    id: id(),
    orgId: text("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    address: text("address").notNull().default(""),
    timezone: kosTimezone("timezone").notNull().default("Asia/Jakarta"),
    caretakerCanPost: boolean("caretaker_can_post").notNull().default(true),
    caretakerCanBroadcast: boolean("caretaker_can_broadcast").notNull().default(true),
    caretakerCanRecordCash: boolean("caretaker_can_record_cash").notNull().default(true),
    /** The earliest last day a tenant's move-out notice can ask for: today + this. */
    noticePeriodDays: smallint("notice_period_days").notNull().default(30),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique("kos_id_org_id_unique").on(t.id, t.orgId),
    index("kos_org_id_idx").on(t.orgId),
    check("kos_name_length", sql`char_length(btrim(${t.name})) between 1 and 60`),
    check("kos_address_length", sql`char_length(${t.address}) <= 200`),
    check("kos_notice_period_days", sql`${t.noticePeriodDays} between 0 and 90`),
    orgIsolation(),
  ],
);

// Kept in lib so client forms can list them without this file.
export { FACILITY_KEYS, type FacilityKey };

export const roomType = pgTable(
  "room_type",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    kosId: text("kos_id").notNull(),
    name: text("name").notNull(),
    sizeLabel: text("size_label"),
    maxOccupants: smallint("max_occupants").notNull().default(1),
    facilities: text("facilities").array().$type<FacilityKey[]>().notNull().default(sql`'{}'::text[]`),
    customFacilities: text("custom_facilities").array().notNull().default(sql`'{}'::text[]`),
    /** Monthly rent for new tenants, now. */
    price: rupiahColumn("price").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "room_type_kos_fk",
      columns: [t.kosId, t.orgId],
      foreignColumns: [kos.id, kos.orgId],
    }).onDelete("cascade"),
    unique("room_type_id_org_id_unique").on(t.id, t.orgId),
    unique("room_type_id_kos_id_org_id_unique").on(t.id, t.kosId, t.orgId),
    uniqueIndex("room_type_kos_id_name_active_unique")
      .on(t.kosId, t.name)
      .where(sql`${t.archivedAt} is null`),
    index("room_type_org_id_kos_id_idx").on(t.orgId, t.kosId),
    check("room_type_name_length", sql`char_length(btrim(${t.name})) between 1 and 40`),
    check("room_type_size_label_length", sql`${t.sizeLabel} is null or char_length(${t.sizeLabel}) <= 20`),
    check("room_type_max_occupants", sql`${t.maxOccupants} between 1 and 2`),
    check("room_type_price", priceRange(t.price)),
    check(
      "room_type_facilities_known",
      sql`${t.facilities} <@ array[${sql.raw(FACILITY_KEYS.map((k) => `'${k}'`).join(", "))}]::text[]`,
    ),
    check("room_type_custom_facilities_count", sql`cardinality(${t.customFacilities}) <= 10`),
    orgIsolation(),
  ],
);

export const room = pgTable(
  "room",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    kosId: text("kos_id").notNull(),
    roomTypeId: text("room_type_id").notNull(),
    name: text("name").notNull(),
    groupLabel: text("group_label"),
    /** The owner's manual setting. What people see comes from `roomStatus()`. */
    status: roomStatus("status").$type<ManualRoomStatus>().notNull().default("vacant"),
    /** This room's own rent for new tenants, instead of its type's. A type price change skips it. */
    rentOverride: rupiahColumn("rent_override"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "room_kos_fk",
      columns: [t.kosId, t.orgId],
      foreignColumns: [kos.id, kos.orgId],
    }).onDelete("cascade"),
    // The type must be in the room's kos.
    foreignKey({
      name: "room_room_type_fk",
      columns: [t.roomTypeId, t.kosId, t.orgId],
      foreignColumns: [roomType.id, roomType.kosId, roomType.orgId],
    }),
    unique("room_id_org_id_unique").on(t.id, t.orgId),
    unique("room_id_kos_id_org_id_unique").on(t.id, t.kosId, t.orgId),
    check("room_rent_override", sql`${t.rentOverride} is null or (${priceRange(t.rentOverride)})`),
    check("room_status_manual", sql`${t.status} <> 'occupied'`),
    uniqueIndex("room_kos_id_name_active_unique")
      .on(t.kosId, t.name)
      .where(sql`${t.archivedAt} is null`),
    index("room_org_id_kos_id_idx").on(t.orgId, t.kosId),
    check("room_name_length", sql`char_length(btrim(${t.name})) between 1 and 20`),
    orgIsolation(),
  ],
);

export const caretakerAssignment = pgTable(
  "caretaker_assignment",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    memberId: text("member_id").notNull(),
    kosId: text("kos_id").notNull(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "caretaker_assignment_member_fk",
      columns: [t.memberId, t.orgId],
      foreignColumns: [member.id, member.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "caretaker_assignment_kos_fk",
      columns: [t.kosId, t.orgId],
      foreignColumns: [kos.id, kos.orgId],
    }).onDelete("cascade"),
    unique("caretaker_assignment_member_id_kos_id_unique").on(t.memberId, t.kosId),
    index("caretaker_assignment_org_id_member_id_idx").on(t.orgId, t.memberId),
    orgIsolation(),
  ],
);

/** One stay: a room, a run of dates and the rent. Up to two occupants share it, and Phase 2 bills it. */
export const tenancy = pgTable(
  "tenancy",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    roomId: text("room_id").notNull(),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    /** Null while open. Set when the last occupant leaves. */
    endsOn: date("ends_on", { mode: "string" }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "tenancy_room_fk",
      columns: [t.roomId, t.orgId],
      foreignColumns: [room.id, room.orgId],
    }).onDelete("cascade"),
    unique("tenancy_id_org_id_unique").on(t.id, t.orgId),
    unique("tenancy_id_room_id_org_id_unique").on(t.id, t.roomId, t.orgId),
    index("tenancy_org_id_room_id_idx").on(t.orgId, t.roomId),
    check("tenancy_dates", sql`${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
    orgIsolation(),
  ],
);

export const tenancyRentReason = pgEnum("tenancy_rent_reason", ["start", "price_change", "type_change", "room_rent_change"]);

/** The rent a stay pays from a date on: `rentOn(rows, date)` picks the latest row on or before it. */
export const tenancyRent = pgTable(
  "tenancy_rent",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    tenancyId: text("tenancy_id").notNull(),
    amount: rupiahColumn("amount").notNull(),
    fromDate: date("from_date", { mode: "string" }).notNull(),
    reason: tenancyRentReason("reason").notNull(),
    /** Null for seed and backfilled rows. */
    createdBy: text("created_by"),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "tenancy_rent_tenancy_fk",
      columns: [t.tenancyId, t.orgId],
      foreignColumns: [tenancy.id, tenancy.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "tenancy_rent_created_by_fk",
      columns: [t.createdBy, t.orgId],
      foreignColumns: [member.id, member.organizationId],
    }),
    unique("tenancy_rent_tenancy_id_from_date_unique").on(t.tenancyId, t.fromDate),
    index("tenancy_rent_org_id_tenancy_id_idx").on(t.orgId, t.tenancyId),
    check("tenancy_rent_amount", priceRange(t.amount)),
    orgIsolation(),
  ],
);

export const occupancy = pgTable(
  "occupancy",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    roomId: text("room_id").notNull(),
    tenancyId: text("tenancy_id").notNull(),
    memberId: text("member_id").notNull(),
    /** In the kos's timezone. */
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    /** Null while living there. */
    endsOn: date("ends_on", { mode: "string" }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "occupancy_room_fk",
      columns: [t.roomId, t.orgId],
      foreignColumns: [room.id, room.orgId],
    }).onDelete("cascade"),
    // NO ACTION: deleting a member with occupancy history fails unless the
    // whole org goes in the same statement.
    foreignKey({
      name: "occupancy_member_fk",
      columns: [t.memberId, t.orgId],
      foreignColumns: [member.id, member.organizationId],
    }),
    // The room must be the tenancy's room.
    foreignKey({
      name: "occupancy_tenancy_fk",
      columns: [t.tenancyId, t.roomId, t.orgId],
      foreignColumns: [tenancy.id, tenancy.roomId, tenancy.orgId],
    }).onDelete("cascade"),
    // One member's stays never overlap. The exclusion constraint in migration
    // 0006 replaces Phase 0's "one open occupancy per member".
    unique("occupancy_id_tenancy_id_org_id_unique").on(t.id, t.tenancyId, t.orgId),
    unique("occupancy_id_member_id_org_id_unique").on(t.id, t.memberId, t.orgId),
    index("occupancy_org_id_room_id_idx").on(t.orgId, t.roomId),
    index("occupancy_org_id_member_id_idx").on(t.orgId, t.memberId),
    index("occupancy_org_id_tenancy_id_idx").on(t.orgId, t.tenancyId),
    check("occupancy_dates", sql`${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
    orgIsolation(),
  ],
);

/** A member's foreign key in a history table: NO ACTION, deferred to commit (migration 0006). */
const memberFk = (name: string, column: Parameters<typeof foreignKey>[0]["columns"][0], orgId: Parameters<typeof foreignKey>[0]["columns"][0]) =>
  foreignKey({ name, columns: [column, orgId], foreignColumns: [member.id, member.organizationId] });

/** E.164 for Indonesian numbers: +62 and 9 to 12 digits (10 to 13 after a leading 0). */
const phoneFormat = (column: unknown) => sql`${column} ~ '^\\+62[0-9]{9,12}$'`;

/**
 * Huni's readable copy of a member, so caretakers never touch Better Auth
 * tables. `display_name` follows `user.name` through `app_sync_profile_name()`.
 */
export const memberProfile = pgTable(
  "member_profile",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    memberId: text("member_id").notNull(),
    displayName: text("display_name").notNull(),
    /** E.164. The join flow requires it from tenants and caretakers. Owners can leave it empty. */
    phone: text("phone"),
    emergencyName: text("emergency_name"),
    emergencyRelation: text("emergency_relation"),
    emergencyPhone: text("emergency_phone"),
    /** Caretakers only: set when the owner removes them. */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "member_profile_member_fk",
      columns: [t.memberId, t.orgId],
      foreignColumns: [member.id, member.organizationId],
    }).onDelete("cascade"),
    unique("member_profile_member_id_unique").on(t.memberId),
    index("member_profile_org_id_member_id_idx").on(t.orgId, t.memberId),
    check("member_profile_phone", sql`${t.phone} is null or ${phoneFormat(t.phone)}`),
    check("member_profile_emergency_phone", sql`${t.emergencyPhone} is null or ${phoneFormat(t.emergencyPhone)}`),
    check("member_profile_emergency_name_length", sql`${t.emergencyName} is null or char_length(${t.emergencyName}) <= 60`),
    check(
      "member_profile_emergency_relation_length",
      sql`${t.emergencyRelation} is null or char_length(${t.emergencyRelation}) <= 30`,
    ),
    orgIsolation(),
  ],
);

export const inviteKind = pgEnum("invite_kind", ["tenant", "caretaker"]);

/** Three letters, a dash, six characters from 23456789ABCDEFGHJKMNPQRSTUVWXYZ. */
export const INVITE_CODE_PATTERN = "^[A-Z]{3}-[2-9A-HJKMNP-Z]{6}$";

export const inviteCode = pgTable(
  "invite_code",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    kind: inviteKind("kind").notNull(),
    code: text("code").notNull(),
    kosId: text("kos_id").notNull(),
    /** Tenant codes only. */
    roomId: text("room_id"),
    /** Tenant codes only. Any date, past ones included. */
    moveInOn: date("move_in_on", { mode: "string" }),
    createdBy: text("created_by").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '7 days'`),
    usedAt: timestamp("used_at", { withTimezone: true }),
    usedByMemberId: text("used_by_member_id"),
    /** Cancelled, regenerated, or its room or kos archived. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "invite_code_kos_fk",
      columns: [t.kosId, t.orgId],
      foreignColumns: [kos.id, kos.orgId],
    }).onDelete("cascade"),
    // A tenant code's room is in the code's kos.
    foreignKey({
      name: "invite_code_room_fk",
      columns: [t.roomId, t.kosId, t.orgId],
      foreignColumns: [room.id, room.kosId, room.orgId],
    }).onDelete("cascade"),
    memberFk("invite_code_created_by_fk", t.createdBy, t.orgId),
    memberFk("invite_code_used_by_fk", t.usedByMemberId, t.orgId),
    unique("invite_code_code_unique").on(t.code),
    index("invite_code_org_id_kos_id_idx").on(t.orgId, t.kosId),
    index("invite_code_org_id_room_id_idx").on(t.orgId, t.roomId),
    check(
      "invite_code_kind_fields",
      sql`(${t.kind} = 'tenant') = (${t.roomId} is not null) and (${t.kind} = 'tenant') = (${t.moveInOn} is not null)`,
    ),
    check("invite_code_format", sql`${t.code} ~ ${sql.raw(`'${INVITE_CODE_PATTERN}'`)}`),
    orgIsolation(),
  ],
);

export const conditionCheckKind = pgEnum("condition_check_kind", ["move_in", "move_out"]);

/** Check-in or check-out: one of each per occupancy at most. Finished once `done_at` is set. */
export const conditionCheck = pgTable(
  "condition_check",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    roomId: text("room_id").notNull(),
    tenancyId: text("tenancy_id").notNull(),
    /** Whose move-in or move-out. */
    occupancyId: text("occupancy_id").notNull(),
    kind: conditionCheckKind("kind").notNull(),
    /** Keys handed over (move-in) or returned (move-out). */
    keysCount: smallint("keys_count"),
    /** Move-out: keys given at move-in. */
    keysTotal: smallint("keys_total"),
    doneBy: text("done_by").notNull(),
    /** Null while the check is in progress. Photos upload as they're taken. */
    doneAt: timestamp("done_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "condition_check_tenancy_fk",
      columns: [t.tenancyId, t.roomId, t.orgId],
      foreignColumns: [tenancy.id, tenancy.roomId, tenancy.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "condition_check_occupancy_fk",
      columns: [t.occupancyId, t.tenancyId, t.orgId],
      foreignColumns: [occupancy.id, occupancy.tenancyId, occupancy.orgId],
    }).onDelete("cascade"),
    memberFk("condition_check_done_by_fk", t.doneBy, t.orgId),
    unique("condition_check_id_org_id_unique").on(t.id, t.orgId),
    unique("condition_check_occupancy_id_kind_unique").on(t.occupancyId, t.kind),
    index("condition_check_org_id_room_id_idx").on(t.orgId, t.roomId),
    check("condition_check_keys", sql`(${t.keysCount} is null or ${t.keysCount} between 0 and 20) and (${t.keysTotal} is null or ${t.keysTotal} between 0 and 20)`),
    orgIsolation(),
  ],
);

/** The default check areas, shown through messages. Custom areas are the owner's or caretaker's own text. */
export const DEFAULT_CHECK_AREAS = ["bed", "wardrobe", "bathroom", "ac_lights"] as const;

export const conditionItem = pgTable(
  "condition_item",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    checkId: text("check_id").notNull(),
    /** A default area key (DEFAULT_CHECK_AREAS) or, when `custom`, the text typed. */
    area: text("area").notNull(),
    custom: boolean("custom").notNull().default(false),
    note: text("note"),
    /** Something's wrong. */
    flagged: boolean("flagged").notNull().default(false),
    /** Storage path under org/<orgId>/. Null until a photo is uploaded. */
    photoPath: text("photo_path"),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "condition_item_check_fk",
      columns: [t.checkId, t.orgId],
      foreignColumns: [conditionCheck.id, conditionCheck.orgId],
    }).onDelete("cascade"),
    index("condition_item_org_id_check_id_idx").on(t.orgId, t.checkId),
    check(
      "condition_item_area",
      sql`case when ${t.custom} then char_length(btrim(${t.area})) between 1 and 40 else ${t.area} in (${sql.raw(DEFAULT_CHECK_AREAS.map((a) => `'${a}'`).join(", "))}) end`,
    ),
    check("condition_item_note_length", sql`${t.note} is null or char_length(${t.note}) <= 200`),
    orgIsolation(),
  ],
);

export const moveRequestStatus = pgEnum("move_request_status", ["waiting", "pending", "approved", "declined", "withdrawn", "done"]);
export const OPEN_MOVE_REQUEST_STATUSES = ["waiting", "pending", "approved"] as const;

export const moveRequest = pgTable(
  "move_request",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    /** Both rooms are in this kos. */
    kosId: text("kos_id").notNull(),
    /** The tenant asking. */
    memberId: text("member_id").notNull(),
    /** The second occupant moving too. */
    withMemberId: text("with_member_id"),
    fromRoomId: text("from_room_id").notNull(),
    toRoomId: text("to_room_id").notNull(),
    status: moveRequestStatus("status").notNull(),
    /** Order on the room's waitlist, by request time. */
    position: integer("position").notNull(),
    /** Set by the owner when approving. */
    moveOn: date("move_on", { mode: "string" }),
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** The owner made this move. The tenant never asked for it, so their notice can't undo it. */
    byOwner: boolean("by_owner").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "move_request_from_room_fk",
      columns: [t.fromRoomId, t.kosId, t.orgId],
      foreignColumns: [room.id, room.kosId, room.orgId],
    }).onDelete("cascade"),
    foreignKey({
      name: "move_request_to_room_fk",
      columns: [t.toRoomId, t.kosId, t.orgId],
      foreignColumns: [room.id, room.kosId, room.orgId],
    }).onDelete("cascade"),
    memberFk("move_request_member_fk", t.memberId, t.orgId),
    memberFk("move_request_with_member_fk", t.withMemberId, t.orgId),
    memberFk("move_request_decided_by_fk", t.decidedBy, t.orgId),
    // One open request per tenant.
    uniqueIndex("move_request_member_id_open_unique")
      .on(t.memberId)
      .where(sql`${t.status} in ('waiting', 'pending', 'approved')`),
    index("move_request_org_id_to_room_id_idx").on(t.orgId, t.toRoomId),
    index("move_request_org_id_member_id_idx").on(t.orgId, t.memberId),
    check("move_request_rooms_differ", sql`${t.fromRoomId} <> ${t.toRoomId}`),
    check("move_request_members_differ", sql`${t.withMemberId} is null or ${t.withMemberId} <> ${t.memberId}`),
    check("move_request_approved_date", sql`${t.status} <> 'approved' or ${t.moveOn} is not null`),
    orgIsolation(),
  ],
);

export const moveOutReason = pgEnum("move_out_reason", ["finished_studies", "new_job", "another_kos", "too_expensive", "other"]);
export const moveOutStatus = pgEnum("move_out_status", ["sent", "confirmed", "withdrawn", "cancelled"]);

export const moveOutNotice = pgTable(
  "move_out_notice",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    memberId: text("member_id").notNull(),
    occupancyId: text("occupancy_id").notNull(),
    lastDay: date("last_day", { mode: "string" }).notNull(),
    reason: moveOutReason("reason"),
    status: moveOutStatus("status").notNull().default("sent"),
    confirmedBy: text("confirmed_by"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    // The notice's member is the occupancy's member.
    foreignKey({
      name: "move_out_notice_occupancy_fk",
      columns: [t.occupancyId, t.memberId, t.orgId],
      foreignColumns: [occupancy.id, occupancy.memberId, occupancy.orgId],
    }).onDelete("cascade"),
    memberFk("move_out_notice_confirmed_by_fk", t.confirmedBy, t.orgId),
    // One open notice per occupancy.
    uniqueIndex("move_out_notice_occupancy_id_open_unique")
      .on(t.occupancyId)
      .where(sql`${t.status} in ('sent', 'confirmed')`),
    index("move_out_notice_org_id_member_id_idx").on(t.orgId, t.memberId),
    orgIsolation(),
  ],
);

/**
 * Inbox updates, written in the same transaction as the event they report.
 * `params` holds ids, dates and amounts only. Names and text are read live, so
 * nothing goes stale.
 */
export const notification = pgTable(
  "notification",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    /** The recipient. */
    memberId: text("member_id").notNull(),
    kosId: text("kos_id").notNull(),
    kind: text("kind").notNull(),
    params: jsonb("params").$type<Record<string, string | number | boolean | null>>().notNull().default(sql`'{}'::jsonb`),
    readAt: timestamp("read_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "notification_member_fk",
      columns: [t.memberId, t.orgId],
      foreignColumns: [member.id, member.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "notification_kos_fk",
      columns: [t.kosId, t.orgId],
      foreignColumns: [kos.id, kos.orgId],
    }).onDelete("cascade"),
    index("notification_org_id_member_id_created_at_idx").on(t.orgId, t.memberId, t.createdAt),
    orgIsolation(),
  ],
);
