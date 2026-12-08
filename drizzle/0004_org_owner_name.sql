-- Custom migration: the org owner's display name, for "Only Ibu Sari can change this"
-- and the caretaker's "Ibu Sari hasn't given you a kos yet" (spec section 10).
--
-- Members other than the owner can't read the member list (Better Auth's member
-- endpoints are owner-only), so this one named function answers one question:
-- the owner's name, and nothing else. It answers only for the org withOrg() set
-- (app.org_id), and only when the user withOrg() set (app.user_id) belongs to it;
-- otherwise null. SECURITY DEFINER with a fixed search_path; only app_user may call it.
CREATE FUNCTION app_org_owner_name() RETURNS text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
  SELECT u.name
    FROM member m
    JOIN "user" u ON u.id = m.user_id
   WHERE m.organization_id = NULLIF(current_setting('app.org_id', true), '')
     AND m.role = 'owner'
     AND EXISTS (
       SELECT 1 FROM member me
        WHERE me.organization_id = m.organization_id
          AND me.user_id = NULLIF(current_setting('app.user_id', true), '')
     )
   LIMIT 1
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION app_org_owner_name() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_org_owner_name() TO app_user;
