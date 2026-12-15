-- Custom migration: every member gets a profile in the same statement that
-- adds them (spec section 5, member_profile: "created with the member"). One
-- rule for every way a member is added: createOwnedOrg(), joining with a code,
-- the demo clone, Better Auth's server-side addMember. The join flow then
-- fills in the phone.
--
-- SECURITY DEFINER, because member_profile is under forced RLS and Better Auth
-- writes members without an org context. It copies only the new member's own
-- user name; app_sync_profile_name() keeps it in step afterwards.
CREATE FUNCTION app_member_profile_on_join() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO member_profile (id, org_id, member_id, display_name)
  SELECT md5(random()::text || clock_timestamp()::text || NEW.id), NEW.organization_id, NEW.id, u.name
    FROM "user" u
   WHERE u.id = NEW.user_id
  ON CONFLICT (member_id) DO NOTHING;
  RETURN NULL;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION app_member_profile_on_join() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER "member_profile_on_join"
  AFTER INSERT ON "member"
  FOR EACH ROW EXECUTE FUNCTION app_member_profile_on_join();--> statement-breakpoint

-- Members added since 0006's backfill (dev and CI branches) get theirs now.
INSERT INTO "member_profile" ("id", "org_id", "member_id", "display_name")
SELECT md5(random()::text || clock_timestamp()::text || m."id"), m."organization_id", m."id", u."name"
  FROM "member" m
  JOIN "user" u ON u."id" = m."user_id"
ON CONFLICT ("member_id") DO NOTHING;
