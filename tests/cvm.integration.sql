\set ON_ERROR_STOP on
-- ONLY a fresh designated susu_cvm_ci database. Build the bundle first.
\ir ../dist/cvm/bootstrap.sql
CREATE FUNCTION pg_temp.assert_true(ok boolean,msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'TEST FAILED: %',msg; END IF; END $$;
CREATE FUNCTION pg_temp.expect_denied(command text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE command;
  EXCEPTION WHEN insufficient_privilege THEN RETURN; END;
  RAISE EXCEPTION 'TEST FAILED: expected permission denial';
END $$;
DO $$
DECLARE s jsonb; identity jsonb; subject text; expiry numeric;
BEGIN
  PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('susu_api','susu_worker')
    AND (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolinherit)), 'runtime roles are constrained');
  SET LOCAL ROLE susu_api;
  -- SET ROLE checks session_user, so a postgres-driven fixture cannot prove this
  -- by switching current_user. Also verify via a real peer-login runtime process.
  PERFORM pg_temp.assert_true(NOT pg_has_role('susu_api','service_role','SET'),'API cannot assume worker role');
  PERFORM pg_temp.expect_denied('SELECT * FROM cvm_auth.sessions');
  PERFORM pg_temp.expect_denied('SELECT cvm_auth.prune_sessions()');
  PERFORM pg_temp.expect_denied('SELECT public.maintain_notifications()');
  PERFORM cvm_auth.issue_session(repeat('a',64));
  PERFORM pg_temp.assert_true(cvm_auth.authenticate(repeat('b',64)) IS NULL,'unknown token denied');
  s:=cvm_auth.authenticate(repeat('a',64));subject:=s->>'subject';expiry:=(s->>'exp')::numeric;
  PERFORM pg_temp.assert_true(length(subject)=36 AND expiry>extract(epoch FROM now()),'server-generated subject and expiry');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',subject,'aud','susu-cvm-test','role','anon',
    'is_anonymous',true,'exp',expiry)::text,true);
  SET LOCAL ROLE anon;
  identity:=public.join_or_create_dorm('CVM auth regression','','leader','5819',true);
  PERFORM pg_temp.expect_denied('SELECT * FROM dorm_private.member_credentials');
  PERFORM pg_temp.expect_denied('SELECT * FROM cvm_auth.sessions');
  PERFORM pg_temp.expect_denied('SELECT public.maintain_notifications()');
  PERFORM pg_temp.expect_denied(format('SELECT cvm_auth.authorize_realtime(%L,%L,%L)',repeat('a',64),identity#>>'{dorm,id}',identity#>>'{member,id}'));
  PERFORM pg_temp.expect_denied(format('INSERT INTO public.members(dorm_id,name,role) VALUES(%L,%L,%L)',identity#>>'{dorm,id}','fake','LEADER'));
  RESET ROLE;
  SET LOCAL ROLE susu_api;
  PERFORM pg_temp.assert_true(cvm_auth.authorize_realtime(repeat('a',64),(identity#>>'{dorm,id}')::uuid,(identity#>>'{member,id}')::uuid),'bound realtime identity allowed');
  PERFORM pg_temp.assert_true(NOT cvm_auth.authorize_realtime(repeat('b',64),(identity#>>'{dorm,id}')::uuid,(identity#>>'{member,id}')::uuid),'unknown realtime token denied');
  PERFORM pg_temp.assert_true(NOT cvm_auth.authorize_realtime(repeat('a',64),gen_random_uuid(),(identity#>>'{member,id}')::uuid),'other realtime dorm denied');
  RESET ROLE;
  UPDATE cvm_auth.sessions SET expires_at=now()-interval '1 second' WHERE token_hash=repeat('a',64);
  SET LOCAL ROLE susu_api;
  PERFORM pg_temp.assert_true(cvm_auth.authenticate(repeat('a',64)) IS NULL,'expired token denied');
  PERFORM pg_temp.assert_true(NOT cvm_auth.authorize_realtime(repeat('a',64),(identity#>>'{dorm,id}')::uuid,(identity#>>'{member,id}')::uuid),'expired realtime denied');
  PERFORM pg_temp.expect_denied(format('SELECT cvm_auth.renew_session(%L)',repeat('a',64)));
  SET LOCAL ROLE susu_worker;
  PERFORM pg_temp.expect_denied('SELECT cvm_auth.issue_session(repeat(''c'',64))');
  PERFORM cvm_auth.prune_sessions();
  SET LOCAL ROLE service_role;
  PERFORM pg_temp.assert_true((public.maintain_notifications()->>'expiredDorms')::integer>=0,'native worker maintains');
  RESET ROLE;
  PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM cvm_auth.sessions WHERE token_hash=repeat('a',64)),'expired session removed');
  PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM dorm_private.member_sessions WHERE auth_subject=subject),'expiry removes binding via FK');
  PERFORM pg_temp.assert_true(EXISTS(SELECT 1 FROM public.members WHERE id=(identity#>>'{member,id}')::uuid),'expiry retains business data');
  RAISE NOTICE 'PASS CVM runtime role separation, opaque token lookup, expiration, FK revocation and maintenance';
END $$;
