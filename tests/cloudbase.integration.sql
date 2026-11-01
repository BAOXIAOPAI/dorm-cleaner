\set ON_ERROR_STOP on
-- ONLY a fresh disposable PostgreSQL 17 database. Never run on CloudBase itself.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id bigint PRIMARY KEY, sub varchar(64));
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb;
$$;
CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'sub'; $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role'; $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated;
\ir ../cloudbase/migrations/20261101070000_migration_probe.sql
\ir ../cloudbase/migrations/20261101071000_session_contract.sql
\ir ../cloudbase/migrations/20261101072000_verified_subject.sql

CREATE FUNCTION pg_temp.assert_true(condition boolean, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF condition IS DISTINCT FROM true THEN RAISE EXCEPTION 'TEST FAILED: %', message; END IF; END $$;
CREATE FUNCTION pg_temp.become(subject text, role_name text DEFAULT 'anon') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', subject, 'role', role_name,
    'aud', 'susu-example-project', 'is_anonymous', true,
    'exp', extract(epoch FROM now())::bigint + 7200)::text, true);
END $$;
CREATE FUNCTION pg_temp.expect_permission(sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE denied boolean := false;
BEGIN
  BEGIN EXECUTE sql;
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  PERFORM pg_temp.assert_true(denied, 'permission must be denied');
END $$;

DO $$
DECLARE a jsonb; b jsonb; again jsonb; i integer;
BEGIN
  SET LOCAL ROLE anon;
  -- These subjects intentionally have no auth.users rows: actual platform behavior.
  PERFORM pg_temp.become('synthetic-anon-a');
  a := public.susu_migration_probe('open', '649273');
  PERFORM pg_temp.assert_true(a->>'phase'='synthetic-only', 'real anonymous token with no auth.users row works');
  PERFORM pg_temp.assert_true((public.susu_migration_session_info()->>'knownAuthUser')::boolean=false, 'probe does not invent auth rows');
  again := public.susu_migration_probe('open', '649273');
  PERFORM pg_temp.assert_true(a->>'probeId'=again->>'probeId', 'duplicate open is idempotent');
  PERFORM pg_temp.assert_true(NOT (a ? 'pin_hash' OR a ? 'auth_subject' OR a ? 'pin'), 'RPC exposes no credentials');
  PERFORM pg_temp.expect_permission('SELECT * FROM susu_migration_private.probes');
  PERFORM pg_temp.expect_permission('SELECT susu_migration_private.require_subject()');
  PERFORM pg_temp.become('synthetic-anon-b');
  b := public.susu_migration_probe('open', '649273');
  PERFORM pg_temp.assert_true(a->>'probeId'<>b->>'probeId', 'identity isolates probes');
  PERFORM pg_temp.expect_permission(format('SELECT public.susu_migration_probe(''read'',NULL,%L)', a->>'probeId'));
  FOR i IN 1..5 LOOP
    PERFORM pg_temp.assert_true(public.susu_migration_probe('verify_pin', '000000')->>'error'='PIN_INVALID', 'bad PIN is a committed result');
  END LOOP;
  PERFORM pg_temp.assert_true(public.susu_migration_probe('verify_pin', '649273')->>'error'='PIN_LOCKED', 'correct PIN does not bypass lock');
  PERFORM pg_temp.become('anon');
  PERFORM pg_temp.expect_permission('SELECT public.susu_migration_probe(''open'',''649273'')');
  PERFORM pg_temp.become('service_account');
  PERFORM pg_temp.expect_permission('SELECT public.susu_migration_probe(''read'')');
  PERFORM pg_temp.become('synthetic-anon-a', 'service_role');
  PERFORM pg_temp.expect_permission('SELECT public.susu_migration_probe(''read'')');
  PERFORM pg_temp.become('synthetic-anon-a');
  PERFORM set_config('request.jwt.claims', (auth.jwt() || '{"aud":"other-environment"}'::jsonb)::text, true);
  PERFORM pg_temp.expect_permission('SELECT public.susu_migration_probe(''read'')');
  PERFORM pg_temp.become('synthetic-anon-a');
  PERFORM set_config('request.jwt.claims', (auth.jwt() || '{"exp":1}'::jsonb)::text, true);
  PERFORM pg_temp.expect_permission('SELECT public.susu_migration_probe(''read'')');
  PERFORM pg_temp.become('synthetic-anon-a');
  PERFORM set_config('request.jwt.claims', (auth.jwt() - 'exp')::text, true);
  PERFORM pg_temp.expect_permission('SELECT public.susu_migration_probe(''read'')');
  PERFORM pg_temp.become('synthetic-anon-a');
  PERFORM set_config('request.jwt.claims', (auth.jwt() || '{"is_anonymous":false}'::jsonb)::text, true);
  PERFORM pg_temp.expect_permission('SELECT public.susu_migration_probe(''read'')');
END $$;

SELECT pg_temp.assert_true(count(*)=2, 'only two isolated fixtures') FROM susu_migration_private.probes;
SELECT pg_temp.assert_true(failed_attempts=5 AND locked_until>now(), 'PIN failures persist after RPC returns')
  FROM susu_migration_private.probes WHERE auth_subject='synthetic-anon-b';
SELECT pg_temp.assert_true(pin_hash ~ '^\$2[aby]\$10\$', 'bcrypt strength retained')
  FROM susu_migration_private.probes WHERE auth_subject='synthetic-anon-a';
SELECT pg_temp.assert_true(count(*)=0, 'platform auth table unchanged') FROM auth.users;
UPDATE susu_migration_private.probes SET locked_until=now()-interval '1 second' WHERE auth_subject='synthetic-anon-b';
DO $$ BEGIN
  SET LOCAL ROLE anon;
  PERFORM pg_temp.become('synthetic-anon-b');
  PERFORM pg_temp.assert_true(public.susu_migration_probe('verify_pin', '649273')->>'phase'='synthetic-only', 'expired lock recovers with correct PIN');
END $$;
\ir ../cloudbase/rollback/20261101071000_session_contract.sql
\ir ../cloudbase/rollback/20261101070000_migration_probe.sql
SELECT pg_temp.assert_true(to_regnamespace('susu_migration_private') IS NULL, 'synthetic schema rollback works');
SELECT 'CloudBase synthetic identity, grants, PIN lock and rollback regression passed' AS result;
