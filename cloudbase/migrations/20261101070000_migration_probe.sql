-- Phase A: synthetic verification only. No production dorm/member data.
-- Target: susu-example-project (Shanghai PG).
-- Keep this migration separate from docs/DATABASE.sql and platform auth tables.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA susu_migration_private;
REVOKE ALL ON SCHEMA susu_migration_private FROM PUBLIC, anon, authenticated;

CREATE TABLE susu_migration_private.probes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL DEFAULT 'susu-example-project',
  auth_subject text NOT NULL,
  pin_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (environment, auth_subject)
);
ALTER TABLE susu_migration_private.probes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE susu_migration_private.probes FROM PUBLIC, anon, authenticated;

-- Real anonymous tokens have role anon too. Checking only that role, or a
-- non-NULL uid, would admit the public key's fixed sub="anon".
CREATE FUNCTION susu_migration_private.require_subject() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sub text := auth.uid();
BEGIN
  IF v_sub IS NULL OR v_sub IN ('anon', 'service_account') OR NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.sub = v_sub
  ) THEN
    RAISE EXCEPTION 'Real user session required' USING ERRCODE = '42501';
  END IF;
  RETURN v_sub;
END $$;

CREATE FUNCTION public.susu_migration_probe(p_action text, p_pin text DEFAULT NULL, p_probe_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_sub text := susu_migration_private.require_subject();
  v_probe susu_migration_private.probes;
  v_role text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role',
    nullif(current_setting('request.jwt.claim.role', true), ''));
BEGIN
  IF p_action NOT IN ('open', 'read', 'verify_pin') OR p_action IS NULL THEN
    RAISE EXCEPTION 'Invalid action' USING ERRCODE = '22023';
  END IF;
  IF p_action IN ('open', 'verify_pin') AND (p_pin IS NULL OR p_pin !~ '^[0-9]{4,6}$') THEN
    RAISE EXCEPTION 'Synthetic PIN must be 4-6 digits' USING ERRCODE = '22023';
  END IF;
  IF p_action = 'open' THEN
    INSERT INTO susu_migration_private.probes(auth_subject, pin_hash)
    VALUES (v_sub, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
    ON CONFLICT (environment, auth_subject) DO NOTHING;
  END IF;
  SELECT * INTO v_probe FROM susu_migration_private.probes
  WHERE environment = 'susu-example-project' AND auth_subject = v_sub
    AND (p_probe_id IS NULL OR id = p_probe_id) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Probe unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_action IN ('open', 'verify_pin') THEN
    IF v_probe.locked_until > clock_timestamp() THEN
      RETURN jsonb_build_object('error', 'PIN_LOCKED');
    END IF;
    IF extensions.crypt(p_pin, v_probe.pin_hash) <> v_probe.pin_hash THEN
      UPDATE susu_migration_private.probes SET
        failed_attempts = CASE WHEN failed_attempts >= 5 THEN 1 ELSE failed_attempts + 1 END,
        locked_until = CASE WHEN failed_attempts >= 4 AND failed_attempts < 5
          THEN clock_timestamp() + interval '5 minutes' ELSE NULL END
      WHERE id = v_probe.id;
      -- Business result, so failed attempts commit rather than roll back.
      RETURN jsonb_build_object('error', 'PIN_INVALID');
    END IF;
    UPDATE susu_migration_private.probes SET failed_attempts = 0, locked_until = NULL WHERE id = v_probe.id;
  END IF;
  RETURN jsonb_build_object('probeId', v_probe.id, 'role', v_role,
    'serverTime', clock_timestamp(), 'phase', 'synthetic-only');
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA susu_migration_private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.susu_migration_probe(text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.susu_migration_probe(text,text,uuid) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
