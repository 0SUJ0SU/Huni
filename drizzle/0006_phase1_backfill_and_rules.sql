-- Custom migration: Phase 1 rules drizzle-kit can't express, and the backfill for
-- live demo orgs (spec sections 5 and 6). Runs in the same transaction as 0005
-- and 0007, so the live database never sees a half-done step.

CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint

-- FORCE row-level security on the new org tables and the new admin-only table.
ALTER TABLE "room_type" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenancy" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenancy_rent" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "member_profile" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "invite_code" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "condition_check" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "condition_item" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "move_request" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "move_out_notice" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "join_attempt" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- join_attempt is admin-only: default privileges granted app_user access when
-- 0005 created it, so take that back. Only app_invite_lookup() writes it.
REVOKE ALL ON "join_attempt" FROM app_user;--> statement-breakpoint
REVOKE ALL ON "join_attempt" FROM PUBLIC;--> statement-breakpoint

-- Foreign keys to a member from history: NO ACTION, checked at commit, like
-- occupancy.member_id (0002). Members are never deleted on their own; deleting
-- the whole org cascades past these in one transaction.
ALTER TABLE "tenancy_rent" ALTER CONSTRAINT "tenancy_rent_created_by_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "invite_code" ALTER CONSTRAINT "invite_code_created_by_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "invite_code" ALTER CONSTRAINT "invite_code_used_by_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "condition_check" ALTER CONSTRAINT "condition_check_done_by_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "move_request" ALTER CONSTRAINT "move_request_member_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "move_request" ALTER CONSTRAINT "move_request_with_member_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "move_request" ALTER CONSTRAINT "move_request_decided_by_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "move_out_notice" ALTER CONSTRAINT "move_out_notice_confirmed_by_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
-- Room types are archived, never deleted; deleting a kos or org cascades to both
-- its rooms and its types, so the room's check waits for commit too.
ALTER TABLE "room" ALTER CONSTRAINT "room_room_type_fk" DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint

-- Custom facilities: each 1 to 30 characters (the count, at most 10, is in the schema).
CREATE FUNCTION app_text_items_between(items text[], lo integer, hi integer) RETURNS boolean
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
  SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(bool_and(char_length(btrim(x)) BETWEEN lo AND hi), true) FROM unnest(items) AS x
$$;--> statement-breakpoint
ALTER TABLE "room_type" ADD CONSTRAINT "room_type_custom_facilities_length" CHECK (app_text_items_between("custom_facilities", 1, 30));--> statement-breakpoint

-- Backfill. Live orgs hold only demos; real orgs have no rooms yet (Phase 0 had no
-- way to add any). Ids are 32 lowercase hex characters, inside the id alphabet.
--
-- 1. Each kos with rooms gets a "Standard" type at the demo's Standard price,
--    and every room points at it.
INSERT INTO "room_type" ("id", "org_id", "kos_id", "name", "max_occupants", "price")
SELECT md5(random()::text || clock_timestamp()::text || k."id"), k."org_id", k."id", 'Standard', 1, 1350000
  FROM "kos" k
 WHERE EXISTS (SELECT 1 FROM "room" r WHERE r."kos_id" = k."id" AND r."org_id" = k."org_id");--> statement-breakpoint
UPDATE "room" r
   SET "room_type_id" = t."id"
  FROM "room_type" t
 WHERE t."kos_id" = r."kos_id" AND t."org_id" = r."org_id" AND t."name" = 'Standard' AND r."room_type_id" IS NULL;--> statement-breakpoint

-- 2. "Occupied" is computed from stays now; the column keeps the owner's setting only.
UPDATE "room" SET "status" = 'vacant' WHERE "status" = 'occupied';--> statement-breakpoint

-- 3. One stay per room for the occupancies it has (Phase 0 put one tenant in a
--    room), starting with the earliest and open while anyone still lives there,
--    with its start rent at the room's price.
INSERT INTO "tenancy" ("id", "org_id", "room_id", "starts_on", "ends_on")
SELECT md5(random()::text || clock_timestamp()::text || o."room_id"), o."org_id", o."room_id", min(o."starts_on"),
       CASE WHEN bool_or(o."ends_on" IS NULL) THEN NULL ELSE max(o."ends_on") END
  FROM "occupancy" o
 GROUP BY o."org_id", o."room_id";--> statement-breakpoint
UPDATE "occupancy" o
   SET "tenancy_id" = t."id"
  FROM "tenancy" t
 WHERE t."room_id" = o."room_id" AND t."org_id" = o."org_id" AND o."tenancy_id" IS NULL;--> statement-breakpoint
INSERT INTO "tenancy_rent" ("id", "org_id", "tenancy_id", "amount", "from_date", "reason")
SELECT md5(random()::text || clock_timestamp()::text || t."id"), t."org_id", t."id", coalesce(r."rent_override", rt."price"), t."starts_on", 'start'
  FROM "tenancy" t
  JOIN "room" r ON r."id" = t."room_id" AND r."org_id" = t."org_id"
  JOIN "room_type" rt ON rt."id" = r."room_type_id" AND rt."org_id" = r."org_id";--> statement-breakpoint

-- 4. A profile for every member, named after their user.
INSERT INTO "member_profile" ("id", "org_id", "member_id", "display_name")
SELECT md5(random()::text || clock_timestamp()::text || m."id"), m."organization_id", m."id", u."name"
  FROM "member" m
  JOIN "user" u ON u."id" = m."user_id"
ON CONFLICT ("member_id") DO NOTHING;--> statement-breakpoint

-- One member's stays never overlap (replaces Phase 0's "one open occupancy per
-- member"), and a room's stays never overlap. Ranges include both ends, so a
-- move can end one stay on the 31st and start the next on the 1st.
ALTER TABLE "occupancy" ADD CONSTRAINT "occupancy_member_no_overlap"
  EXCLUDE USING gist ("org_id" WITH =, "member_id" WITH =, daterange("starts_on", "ends_on", '[]') WITH &&);--> statement-breakpoint
ALTER TABLE "tenancy" ADD CONSTRAINT "tenancy_room_no_overlap"
  EXCLUDE USING gist ("org_id" WITH =, "room_id" WITH =, daterange("starts_on", "ends_on", '[]') WITH &&);--> statement-breakpoint

-- A stay's occupants: inside the stay's dates, and never more at once than the
-- room's type allows. Checked at commit (constraint triggers), so a write path
-- can change a stay and its occupancies in any order. Runs as the caller, so
-- RLS applies as usual. `from_date` limits the count to occupancies not over
-- before it: a type change or a lower max can't be refused because of the past.
CREATE FUNCTION app_check_tenancy(p_tenancy_id text, p_from date) RETURNS void
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
DECLARE
  t record;
  worst bigint;
BEGIN
  SELECT tn."starts_on", tn."ends_on", rt."max_occupants"
    INTO t
    FROM "tenancy" tn
    JOIN "room" r ON r."id" = tn."room_id" AND r."org_id" = tn."org_id"
    JOIN "room_type" rt ON rt."id" = r."room_type_id" AND rt."org_id" = r."org_id"
   WHERE tn."id" = p_tenancy_id;
  IF NOT FOUND THEN
    RETURN; -- deleted later in the same transaction
  END IF;

  IF EXISTS (
    SELECT 1 FROM "occupancy" o
     WHERE o."tenancy_id" = p_tenancy_id
       AND (o."starts_on" < t."starts_on"
            OR (t."ends_on" IS NOT NULL AND (o."ends_on" IS NULL OR o."ends_on" > t."ends_on")))
  ) THEN
    RAISE EXCEPTION 'An occupancy falls outside its stay %', p_tenancy_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'occupancy_within_tenancy';
  END IF;

  -- The most occupants at once is reached on some occupant's first day.
  SELECT max(n) INTO worst FROM (
    SELECT count(*) AS n
      FROM "occupancy" a
      JOIN "occupancy" b ON b."tenancy_id" = a."tenancy_id"
                        AND daterange(b."starts_on", b."ends_on", '[]') @> a."starts_on"
     WHERE a."tenancy_id" = p_tenancy_id
       AND (p_from IS NULL OR a."ends_on" IS NULL OR a."ends_on" >= p_from)
     GROUP BY a."id"
  ) per_start;
  IF worst > t."max_occupants" THEN
    RAISE EXCEPTION 'Stay % has more occupants at once than its room allows', p_tenancy_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'tenancy_max_occupants';
  END IF;
END
$$;--> statement-breakpoint

CREATE FUNCTION app_occupancy_check_trigger() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM app_check_tenancy(NEW."tenancy_id", NULL);
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "occupancy_tenancy_check"
  AFTER INSERT OR UPDATE OF "starts_on", "ends_on", "tenancy_id" ON "occupancy"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_occupancy_check_trigger();--> statement-breakpoint

CREATE FUNCTION app_tenancy_check_trigger() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM app_check_tenancy(NEW."id", NULL);
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "tenancy_occupancy_check"
  AFTER UPDATE OF "starts_on", "ends_on" ON "tenancy"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_tenancy_check_trigger();--> statement-breakpoint

-- A room changing type, or a type's max changing, is checked against stays that
-- aren't over (from yesterday, so a kos ahead of UTC is never refused early).
CREATE FUNCTION app_room_type_change_trigger() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
DECLARE
  tn record;
BEGIN
  FOR tn IN
    SELECT t."id" FROM "tenancy" t
      JOIN "room" r ON r."id" = t."room_id" AND r."org_id" = t."org_id"
     WHERE (CASE WHEN TG_TABLE_NAME = 'room' THEN r."id" = NEW."id" ELSE r."room_type_id" = NEW."id" END)
       AND (t."ends_on" IS NULL OR t."ends_on" >= current_date - 1)
  LOOP
    PERFORM app_check_tenancy(tn."id", current_date - 1);
  END LOOP;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "room_occupants_check"
  AFTER UPDATE OF "room_type_id" ON "room"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_room_type_change_trigger();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "room_type_occupants_check"
  AFTER UPDATE OF "max_occupants" ON "room_type"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_room_type_change_trigger();--> statement-breakpoint

-- Run the deferred checks the backfill queued now, so 0007 (in the same
-- transaction) can alter these tables.
SET CONSTRAINTS ALL IMMEDIATE;
