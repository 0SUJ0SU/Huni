-- Custom migration: the pre-org functions for joining with a code, and the
-- profile name sync (spec sections 5 and 6). Each is SECURITY DEFINER with a
-- fixed search_path, answers the least it can, and only app_user may call it.

-- Typed input is case-insensitive and ignores spaces and dashes: "mlt 7b4k2q"
-- and "MLT7B4K2Q" are both MLT-7B4K2Q. Anything else is returned as typed, so
-- it simply isn't found.
CREATE FUNCTION app_normalize_invite_code(p_code text) RETURNS text
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
  SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE
    WHEN char_length(c) = 9 THEN substr(c, 1, 3) || '-' || substr(c, 4)
    ELSE c
  END
  FROM (SELECT upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')) AS c) AS typed
$$;--> statement-breakpoint

-- What the Join page shows for a code. Records the attempt in join_attempt;
-- only a code that doesn't exist counts as a failed try. After 10 failed
-- tries for one key in 10 minutes it answers rate_limited, without recording,
-- so the limit lifts 10 minutes after the last counted try.
--
-- status: valid, expired, used, revoked, demo, not_found, rate_limited.
-- valid fills every field; expired, used and revoked give only the owner's
-- name (for "Ask Ibu Sari for a new code"); a demo org's code gives nothing.
CREATE FUNCTION app_invite_lookup(p_code text, p_key_hash text)
  RETURNS TABLE (
    status text,
    kind invite_kind,
    kos_name text,
    kos_address text,
    room_name text,
    room_type_name text,
    price bigint,
    move_in_on date,
    owner_name text
  )
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  c record;
  v_found boolean;
  v_owner text;
BEGIN
  IF coalesce(p_key_hash, '') = '' THEN
    RAISE EXCEPTION 'app_invite_lookup: key_hash is required';
  END IF;

  IF (SELECT count(*) FROM join_attempt
       WHERE key_hash = p_key_hash AND NOT ok AND created_at > now() - interval '10 minutes') >= 10 THEN
    RETURN QUERY SELECT 'rate_limited'::text, NULL::invite_kind, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::bigint, NULL::date, NULL::text;
    RETURN;
  END IF;

  SELECT i.id, i.org_id, i.kind, i.kos_id, i.room_id, i.move_in_on, i.expires_at, i.used_at, i.revoked_at, o.is_demo
    INTO c
    FROM invite_code i
    JOIN organization o ON o.id = i.org_id
   WHERE i.code = app_normalize_invite_code(p_code);
  v_found := FOUND;

  INSERT INTO join_attempt (id, key_hash, ok) VALUES (md5(random()::text || clock_timestamp()::text), p_key_hash, v_found);

  IF NOT v_found THEN
    RETURN QUERY SELECT 'not_found'::text, NULL::invite_kind, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::bigint, NULL::date, NULL::text;
    RETURN;
  END IF;

  IF c.is_demo THEN
    RETURN QUERY SELECT 'demo'::text, NULL::invite_kind, NULL::text, NULL::text, NULL::text, NULL::text,
                        NULL::bigint, NULL::date, NULL::text;
    RETURN;
  END IF;

  SELECT u.name INTO v_owner
    FROM member m JOIN "user" u ON u.id = m.user_id
   WHERE m.organization_id = c.org_id AND m.role = 'owner';

  IF c.used_at IS NOT NULL OR c.revoked_at IS NOT NULL OR c.expires_at <= now() THEN
    RETURN QUERY SELECT
      CASE WHEN c.used_at IS NOT NULL THEN 'used' WHEN c.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END,
      NULL::invite_kind, NULL::text, NULL::text, NULL::text, NULL::text, NULL::bigint, NULL::date, v_owner;
    RETURN;
  END IF;

  RETURN QUERY
    SELECT 'valid'::text, c.kind, k.name, k.address, r.name, rt.name, coalesce(r.rent_override, rt.price), c.move_in_on, v_owner
      FROM kos k
      LEFT JOIN room r ON r.id = c.room_id AND r.org_id = c.org_id
      LEFT JOIN room_type rt ON rt.id = r.room_type_id AND rt.org_id = r.org_id
     WHERE k.id = c.kos_id AND k.org_id = c.org_id;
END
$$;--> statement-breakpoint

-- Claims a code for the user withOrg() set (app.user_id), and only for them:
-- locks the row, checks it's still open, sets used_at. Two claims at once
-- queue on the lock; the second sees used_at and gets 'used'. Returns where
-- the code leads and the owner's member id, for the "joined" notification.
--
-- status: claimed, used, revoked, expired, demo, not_found.
CREATE FUNCTION app_invite_claim(p_code text, p_user_id text)
  RETURNS TABLE (
    status text,
    code_id text,
    org_id text,
    kind invite_kind,
    kos_id text,
    room_id text,
    move_in_on date,
    owner_member_id text
  )
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  c record;
  v_demo boolean;
  v_owner text;
BEGIN
  IF coalesce(p_user_id, '') = '' OR p_user_id IS DISTINCT FROM NULLIF(current_setting('app.user_id', true), '') THEN
    RAISE EXCEPTION 'app_invite_claim: a code can only be claimed by the signed-in user'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT i.* INTO c FROM invite_code i WHERE i.code = app_normalize_invite_code(p_code) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'not_found'::text, NULL::text, NULL::text, NULL::invite_kind, NULL::text, NULL::text, NULL::date, NULL::text;
    RETURN;
  END IF;

  SELECT o.is_demo INTO v_demo FROM organization o WHERE o.id = c.org_id;
  IF v_demo THEN
    RETURN QUERY SELECT 'demo'::text, NULL::text, NULL::text, NULL::invite_kind, NULL::text, NULL::text, NULL::date, NULL::text;
    RETURN;
  END IF;

  IF c.used_at IS NOT NULL OR c.revoked_at IS NOT NULL OR c.expires_at <= now() THEN
    RETURN QUERY SELECT
      CASE WHEN c.used_at IS NOT NULL THEN 'used' WHEN c.revoked_at IS NOT NULL THEN 'revoked' ELSE 'expired' END,
      NULL::text, NULL::text, NULL::invite_kind, NULL::text, NULL::text, NULL::date, NULL::text;
    RETURN;
  END IF;

  UPDATE invite_code SET used_at = now(), updated_at = now() WHERE id = c.id;
  SELECT m.id INTO v_owner FROM member m WHERE m.organization_id = c.org_id AND m.role = 'owner';

  RETURN QUERY SELECT 'claimed'::text, c.id, c.org_id, c.kind, c.kos_id, c.room_id, c.move_in_on, v_owner;
END
$$;--> statement-breakpoint

-- Gives a claimed code back when a later step of joining fails. Only a code
-- claimed in the last 10 minutes and never tied to a member: a finished join
-- can't be undone, and an old claim can't be reopened.
CREATE FUNCTION app_invite_release(p_code_id text) RETURNS boolean
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE invite_code
     SET used_at = NULL, updated_at = now()
   WHERE id = p_code_id
     AND used_at IS NOT NULL
     AND used_at > now() - interval '10 minutes'
     AND used_by_member_id IS NULL;
  RETURN FOUND;
END
$$;--> statement-breakpoint

-- Keeps member_profile.display_name in step with user.name, from Better Auth's
-- user.update.after hook. Changes only the profiles of the user withOrg() set
-- (app.user_id), in every org they belong to. Returns how many it changed.
CREATE FUNCTION app_sync_profile_name(p_name text) RETURNS integer
  LANGUAGE plpgsql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_temp
AS $$
DECLARE
  v_user text := NULLIF(current_setting('app.user_id', true), '');
  v_count integer;
BEGIN
  IF v_user IS NULL OR char_length(btrim(coalesce(p_name, ''))) = 0 THEN
    RETURN 0;
  END IF;
  UPDATE member_profile p
     SET display_name = btrim(p_name), updated_at = now()
    FROM member m
   WHERE m.id = p.member_id AND m.organization_id = p.org_id AND m.user_id = v_user
     AND p.display_name IS DISTINCT FROM btrim(p_name);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION app_invite_lookup(text, text) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app_invite_claim(text, text) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app_invite_release(text) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION app_sync_profile_name(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_invite_lookup(text, text) TO app_user;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_invite_claim(text, text) TO app_user;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_invite_release(text) TO app_user;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_sync_profile_name(text) TO app_user;
