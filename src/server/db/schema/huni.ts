/**
 * Huni's org-owned tables (spec section 5).
 *
 * Every table here has org_id, created_at, updated_at, an index starting with
 * org_id, and the `org_isolation` RLS policy for app_user. FORCE ROW LEVEL
 * SECURITY and the grants live in the custom migration after the generated one;
 * the RLS meta-test fails if a table with org_id misses any of it.
 *
 * Every foreign key on the org chain cascades, so deleting an organization
 * deletes everything it owns. occupancy.member_id is the exception (NO ACTION):
 * a member with occupancy history can't be deleted on its own, only together
 * with the whole org.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  pgEnum,
  pgPolicy,
  pgRole,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { newId } from "../id";
import { member, organization } from "./auth";

/** Created by `pnpm db:setup-role`; migrations only reference it. */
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
export const roomStatus = pgEnum("room_status", ["vacant", "occupied", "reserved", "maintenance"]);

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
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique("kos_id_org_id_unique").on(t.id, t.orgId),
    index("kos_org_id_idx").on(t.orgId),
    check("kos_name_length", sql`char_length(btrim(${t.name})) between 1 and 60`),
    check("kos_address_length", sql`char_length(${t.address}) <= 200`),
    orgIsolation(),
  ],
);

export const room = pgTable(
  "room",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    kosId: text("kos_id").notNull(),
    name: text("name").notNull(),
    groupLabel: text("group_label"),
    status: roomStatus("status").notNull().default("vacant"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "room_kos_fk",
      columns: [t.kosId, t.orgId],
      foreignColumns: [kos.id, kos.orgId],
    }).onDelete("cascade"),
    unique("room_id_org_id_unique").on(t.id, t.orgId),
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

export const occupancy = pgTable(
  "occupancy",
  {
    id: id(),
    orgId: text("org_id").notNull(),
    roomId: text("room_id").notNull(),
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
    // whole org goes in the same statement (spec section 16).
    foreignKey({
      name: "occupancy_member_fk",
      columns: [t.memberId, t.orgId],
      foreignColumns: [member.id, member.organizationId],
    }),
    uniqueIndex("occupancy_member_id_current_unique")
      .on(t.memberId)
      .where(sql`${t.endsOn} is null`),
    index("occupancy_org_id_room_id_idx").on(t.orgId, t.roomId),
    check("occupancy_dates", sql`${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
    orgIsolation(),
  ],
);
