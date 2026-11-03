\set ON_ERROR_STOP on
-- Administrator-only test setup, no public endpoint. The user explicitly approved
-- adding named synthetic CVM acceptance rooms. Never select a real user's device.
BEGIN;
DO $$ BEGIN
  IF current_database() NOT IN ('susu_cvm_test','susu_cvm_ci') THEN RAISE EXCEPTION 'Unexpected database'; END IF;
END $$;
CREATE FUNCTION pg_temp.activate_acceptance_device(p_name text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE ids text[]; rooms integer;
BEGIN
  IF p_name !~ '^CVMPhone[0-9]+R[0-9]+$' THEN RAISE EXCEPTION 'Invalid synthetic fixture name'; END IF;
  SELECT count(*) INTO rooms FROM public.dorm_groups WHERE name=p_name AND created_at>now()-interval '1 hour';
  IF rooms<>1 THEN RETURN false; END IF;
  SELECT array_agg(DISTINCT i.registration_id) INTO ids
    FROM dorm_private.push_installations i
    JOIN public.members m ON m.id=i.member_id AND m.dorm_id=i.dorm_id
    JOIN public.dorm_groups d ON d.id=m.dorm_id
    JOIN dorm_private.member_sessions s ON s.member_id=m.id AND s.auth_subject=i.auth_subject AND s.environment='susu-cvm-test'
    WHERE d.name=p_name AND d.created_at>now()-interval '1 hour' AND m.name='PhoneTest'
      AND i.active AND i.app_version='0.3.8';
  IF cardinality(ids) IS DISTINCT FROM 1 THEN RETURN false; END IF;
  PERFORM 1 FROM dorm_private.push_delivery_config WHERE singleton FOR UPDATE;
  IF EXISTS(SELECT 1 FROM dorm_private.push_delivery_config WHERE singleton AND enabled AND mode='production') THEN
    RAISE EXCEPTION 'Refuse to interrupt production delivery';
  END IF;
  UPDATE dorm_private.push_delivery_config SET mode='test',test_registration_ids=ids,updated_at=now() WHERE singleton;
  PERFORM public.set_push_delivery_enabled(true);
  RETURN true;
END $$;
SELECT pg_temp.activate_acceptance_device(:'fixture_dorm');
COMMIT;
