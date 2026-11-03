\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'susu_cvm_ci' THEN RAISE EXCEPTION 'Disposable CI database only'; END IF; END $$;
\set fixture_dorm CVMPhone123456R1
\ir ../scripts/prepare-cvm-push-acceptance.sql
DO $$
DECLARE identity jsonb; session jsonb; subject text; allowed boolean; did uuid;
BEGIN
  IF pg_temp.activate_acceptance_device('CVMPhone123456R1') THEN RAISE EXCEPTION 'Missing device must not enable sends'; END IF;
  BEGIN
    PERFORM pg_temp.activate_acceptance_device('real-room');
    RAISE EXCEPTION 'Expected invalid fixture rejection' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN NULL; END;
  PERFORM cvm_auth.issue_session(repeat('d',64));
  session:=cvm_auth.authenticate(repeat('d',64));subject:=session->>'subject';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',subject,'aud','susu-cvm-test','role','anon','is_anonymous',true,'exp',session->'exp')::text,true);
  SET LOCAL ROLE anon;
  identity:=public.join_or_create_dorm('CVMPhone123456R1','','PhoneTest','5839',true);
  did:=(identity#>>'{dorm,id}')::uuid;
  PERFORM public.register_push_installation(did,(identity#>>'{member,id}')::uuid,gen_random_uuid(),'ci_acceptance_device_123','0.3.8');
  RESET ROLE;
  IF NOT pg_temp.activate_acceptance_device('CVMPhone123456R1') THEN RAISE EXCEPTION 'Bound synthetic device should enable'; END IF;
  IF NOT EXISTS(SELECT 1 FROM dorm_private.push_delivery_config WHERE enabled AND mode='test' AND test_registration_ids=ARRAY['ci_acceptance_device_123']) THEN
    RAISE EXCEPTION 'Must only allow the exact synthetic device';
  END IF;
  UPDATE dorm_private.push_delivery_config SET mode='production' WHERE singleton;
  BEGIN
    PERFORM pg_temp.activate_acceptance_device('CVMPhone123456R1');
    RAISE EXCEPTION 'Expected production protection' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN NULL; END;
  IF NOT EXISTS(SELECT 1 FROM dorm_private.push_delivery_config WHERE enabled AND mode='production') THEN RAISE EXCEPTION 'Production config changed'; END IF;
  UPDATE dorm_private.push_delivery_config SET enabled=false,mode=NULL,test_registration_ids='{}' WHERE singleton;
  DELETE FROM dorm_private.member_sessions WHERE auth_subject=subject;
  IF pg_temp.activate_acceptance_device('CVMPhone123456R1') THEN RAISE EXCEPTION 'Revoked binding must not enable'; END IF;
  RAISE NOTICE 'PASS exact synthetic device allowlist, missing device, invalid fixture, production protection and binding revocation';
END $$;
