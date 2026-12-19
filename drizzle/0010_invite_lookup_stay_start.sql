-- Custom migration: the Join card shows the date the stay really starts, the
-- same date redeemInvite() writes. CREATE OR REPLACE keeps the grants from 0008.
CREATE OR REPLACE FUNCTION app_invite_lookup(p_code text, p_key_hash text)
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
    SELECT 'valid'::text, c.kind, k.name, k.address, r.name, rt.name, coalesce(r.rent_override, rt.price),
           -- The date the tenant actually moves in. A code dated before a stay
           -- already booked in the room joins that stay from its first day.
           greatest(c.move_in_on, (
             SELECT t.starts_on FROM tenancy t
              WHERE t.room_id = c.room_id AND t.org_id = c.org_id
                AND (t.ends_on IS NULL OR t.ends_on >= c.move_in_on)
              ORDER BY t.starts_on
              LIMIT 1)),
           v_owner
      FROM kos k
      LEFT JOIN room r ON r.id = c.room_id AND r.org_id = c.org_id
      LEFT JOIN room_type rt ON rt.id = r.room_type_id AND rt.org_id = r.org_id
     WHERE k.id = c.kos_id AND k.org_id = c.org_id;
END
$$;
