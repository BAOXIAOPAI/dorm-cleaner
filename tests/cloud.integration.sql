\set ON_ERROR_STOP on
-- CI ONLY: run against a disposable EMPTY PostgreSQL 17 database, never a real Supabase project.
-- psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/cloud.integration.sql
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
INSERT INTO auth.users(id)
  SELECT ('00000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid FROM generate_series(1, 8) i;
CREATE PUBLICATION supabase_realtime;
\ir ../docs/DATABASE.sql

CREATE FUNCTION pg_temp.assert_true(p_condition boolean, p_message text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_condition IS DISTINCT FROM true THEN RAISE EXCEPTION 'TEST FAILED: %', p_message; END IF;
END $$;
CREATE FUNCTION pg_temp.become(p_number integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-' || lpad(p_number::text, 12, '0'), true);
END $$;
CREATE FUNCTION pg_temp.expect_error(p_sql text, p_pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_failed boolean := false;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
    IF SQLERRM !~ p_pattern THEN RAISE EXCEPTION 'TEST FAILED: unexpected error: % (expected %)', SQLERRM, p_pattern; END IF;
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'TEST FAILED: expected error matching %', p_pattern; END IF;
END $$;

-- Exercise the migration against the previous function on this disposable database.
\ir ../docs/migrations/20261029_empty_new_dorm.rollback.sql
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000008', false);
CREATE TEMP TABLE migration_snapshot AS
  SELECT public.join_or_create_dorm('迁移保留测试', '', '迁移舍长', '5678', true) AS identity,
    (SELECT proacl::text FROM pg_proc WHERE oid = 'dorm_private.join_or_create_dorm(text,text,text,text,boolean)'::regprocedure) AS acl;
\ir ../docs/migrations/20261029_empty_new_dorm.sql
\ir ../docs/migrations/20261029_empty_new_dorm.sql
DO $$
DECLARE saved jsonb; saved_acl text;
BEGIN
  SELECT identity, acl INTO saved, saved_acl FROM migration_snapshot;
  PERFORM pg_temp.assert_true((SELECT count(*) FROM public.tasks WHERE dorm_id = (saved#>>'{dorm,id}')::uuid) = 2, 'migration preserves existing preset tasks');
  PERFORM pg_temp.assert_true((SELECT count(*) FROM public.task_rosters r JOIN public.tasks t ON t.id=r.task_id WHERE t.dorm_id = (saved#>>'{dorm,id}')::uuid) = 2, 'migration preserves existing rosters');
  PERFORM pg_temp.assert_true((SELECT proacl::text FROM pg_proc WHERE oid = 'dorm_private.join_or_create_dorm(text,text,text,text,boolean)'::regprocedure) IS NOT DISTINCT FROM saved_acl, 'migration preserves function grants');
END $$;

DO $$
DECLARE
  leader jsonb; a jsonb; b jsonb; c jsonb; newcomer jsonb; other_dorm jsonb; latest jsonb; rebound jsonb;
  details jsonb; task_id uuid; poll jsonb; result jsonb; cleaned jsonb; reordered jsonb; subset jsonb;
  subset_rosters uuid[]; reversed uuid[]; v_member uuid; v_user integer; attempt integer;
BEGIN
  -- This block is SECURITY INVOKER. Switching roles exercises real grants and RLS.
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.become(1);
  leader := public.join_or_create_dorm('测试宿舍', '', '舍长', '5678', true);
  PERFORM pg_temp.assert_true((leader#>>'{dorm,code}') ~ '^[A-Z0-9]{6}$', 'six-character invitation');
  PERFORM pg_temp.assert_true(NOT ((leader->'member') ? 'pinCode'), 'PIN never returned');
  details := public.get_dorm_details((leader#>>'{dorm,id}')::uuid);
  PERFORM pg_temp.assert_true(jsonb_array_length(details->'tasks') = 0, 'new cloud dorm starts without preset tasks');
  PERFORM public.create_cleaning_task((leader#>>'{dorm,id}')::uuid, (leader#>>'{member,id}')::uuid, '自建任务', '', ARRAY[(leader#>>'{member,id}')::uuid]);
  PERFORM pg_temp.become(2);
  a := public.join_or_create_dorm('', leader#>>'{dorm,code}', '成员1', '5678', false);
  PERFORM pg_temp.become(3);
  b := public.join_or_create_dorm('', leader#>>'{dorm,code}', '成员2', '5678', false);
  PERFORM pg_temp.become(4);
  c := public.join_or_create_dorm('', leader#>>'{dorm,code}', '成员3', '5678', false);
  details := public.get_dorm_details((leader#>>'{dorm,id}')::uuid);
  PERFORM pg_temp.assert_true(jsonb_array_length(details->'members') = 4, 'four members');
  PERFORM pg_temp.assert_true(jsonb_array_length(details#>'{tasks,0,rosters}') = 4, 'new members appended');
  task_id := (details#>>'{tasks,0,id}')::uuid;
  PERFORM pg_temp.become(2);
  poll := public.create_cleaning_poll((leader#>>'{dorm,id}')::uuid, task_id, (a#>>'{member,id}')::uuid, '脏了');
  PERFORM pg_temp.assert_true(poll->>'status' = 'ACTIVE' AND (poll->>'threshold')::integer = 2, 'ordinary first vote waits');
  PERFORM pg_temp.expect_error(format('select public.create_cleaning_poll(%L,%L,%L,%L)',
    leader#>>'{dorm,id}', task_id, a#>>'{member,id}', '重复'), '已有');
  PERFORM pg_temp.become(4);
  result := public.cast_cleaning_vote((poll->>'id')::uuid, (c#>>'{member,id}')::uuid, 'AGREE');
  PERFORM pg_temp.assert_true(result#>>'{task,status}' = 'PENDING_CLEAN', 'threshold approves');
  PERFORM pg_temp.become(3);
  PERFORM pg_temp.expect_error(format('select public.complete_cleaning(%L,%L,%L)', task_id, b#>>'{member,id}', ''), '只有本轮');
  PERFORM pg_temp.become(1);
  cleaned := public.complete_cleaning(task_id, (leader#>>'{member,id}')::uuid, '完成');
  PERFORM pg_temp.assert_true(cleaned->>'status' = 'CLEAN' AND (cleaned->>'currentRosterIndex')::integer = 1, 'completion advances once');
  PERFORM pg_temp.expect_error(format('select public.complete_cleaning(%L,%L,%L)', task_id, leader#>>'{member,id}', ''), '已确认');
  details := public.get_dorm_details((leader#>>'{dorm,id}')::uuid);
  PERFORM pg_temp.assert_true(jsonb_array_length(details->'logs') = 1, 'one completion log');
  RAISE NOTICE 'PASS threshold, role authorization, duplicate poll/completion protection';

  SELECT array_agg((r->>'memberId')::uuid ORDER BY ordinal DESC) INTO reversed
    FROM jsonb_array_elements(cleaned->'rosters') WITH ORDINALITY AS rows(r, ordinal);
  reordered := public.update_task_roster(task_id, (leader#>>'{member,id}')::uuid, reversed);
  PERFORM pg_temp.assert_true(reordered#>>ARRAY['rosters', reordered->>'currentRosterIndex', 'memberId'] = cleaned#>>'{rosters,1,memberId}', 'reorder preserves current cleaner');
  poll := public.create_cleaning_poll((leader#>>'{dorm,id}')::uuid, task_id, (leader#>>'{member,id}')::uuid, '舍长发起');
  PERFORM pg_temp.assert_true(poll->>'status' = 'APPROVED', 'leader first vote approved');
  details := public.get_dorm_details((leader#>>'{dorm,id}')::uuid);
  PERFORM pg_temp.assert_true((SELECT t->>'status' FROM jsonb_array_elements(details->'tasks') t WHERE t->>'id' = task_id::text) = 'PENDING_CLEAN', 'approved never overwritten with VOTING');
  PERFORM pg_temp.expect_error(format('select public.update_task_roster(%L,%L,%L::uuid[])', task_id, leader#>>'{member,id}', reversed), '暂不能');
  PERFORM public.complete_cleaning(task_id, (leader#>>'{member,id}')::uuid, '舍长兜底');
  details := public.get_dorm_details((leader#>>'{dorm,id}')::uuid);
  PERFORM pg_temp.assert_true((SELECT l->>'memberId' FROM jsonb_array_elements(details->'logs') l WHERE l->>'note' LIKE '舍长兜底%') = poll->>'targetMemberId', 'leader confirmation credits assigned cleaner');
  RAISE NOTICE 'PASS leader initial-vote regression, reorder and delegated confirmation';

  PERFORM pg_temp.become(2);
  poll := public.create_cleaning_poll((leader#>>'{dorm,id}')::uuid, task_id, (a#>>'{member,id}')::uuid, '冻结资格');
  PERFORM pg_temp.become(5);
  newcomer := public.join_or_create_dorm('', leader#>>'{dorm,code}', '后来成员', '5678', false);
  PERFORM pg_temp.expect_error(format('select public.cast_cleaning_vote(%L,%L,%L)', poll->>'id', newcomer#>>'{member,id}', 'AGREE'), '发起后加入');
  RESET ROLE;
  UPDATE public.polls SET expires_at = now() - interval '1 second' WHERE id = (poll->>'id')::uuid;
  SET LOCAL ROLE authenticated;
  details := public.get_dorm_details((leader#>>'{dorm,id}')::uuid);
  result := (SELECT t FROM jsonb_array_elements(details->'tasks') t WHERE t->>'id' = task_id::text);
  PERFORM pg_temp.assert_true(result->>'status' = 'CLEAN' AND jsonb_array_length(result->'rosters') = 5, 'expiry restores clean and appends pending member');
  RAISE NOTICE 'PASS frozen voters, lazy expiration and pending roster append';

  PERFORM pg_temp.become(6);
  other_dorm := public.join_or_create_dorm('另一宿舍', '', '另舍长', '9876', true);
  PERFORM pg_temp.assert_true((SELECT count(*) FROM public.cleaning_logs) = 0, 'other dorm cannot read history');
  PERFORM pg_temp.expect_error(format('select public.get_dorm_details(%L)', leader#>>'{dorm,id}'), '失效');
  PERFORM pg_temp.expect_error('update public.members set role = ''LEADER''', 'permission denied');
  PERFORM pg_temp.expect_error('select * from dorm_private.member_credentials', 'permission denied');
  PERFORM pg_temp.expect_error(format('select public.create_cleaning_poll(%L,%L,%L,%L)', leader#>>'{dorm,id}', task_id, a#>>'{member,id}', '越权'), '权限');
  RESET ROLE;
  SET LOCAL ROLE anon;
  PERFORM pg_temp.expect_error(format('select public.get_dorm_details(%L)', leader#>>'{dorm,id}'), 'permission denied');
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.become(7);
  FOR attempt IN 1..5 LOOP
    result := public.join_or_create_dorm('', leader#>>'{dorm,code}', '成员1', '0000', false);
    PERFORM pg_temp.assert_true(result ? 'error', 'wrong PIN rejected');
  END LOOP;
  result := public.join_or_create_dorm('', leader#>>'{dorm,code}', '成员1', '5678', false);
  PERFORM pg_temp.assert_true(result->>'error' ~ '15 分钟', 'five failures lock correct PIN too');
  RESET ROLE;
  UPDATE dorm_private.member_credentials SET locked_until = now() - interval '1 second' WHERE member_id = (a#>>'{member,id}')::uuid;
  SET LOCAL ROLE authenticated;
  rebound := public.join_or_create_dorm('', leader#>>'{dorm,code}', '成员1', '5678', false);
  PERFORM pg_temp.assert_true(rebound#>>'{member,id}' = a#>>'{member,id}', 'correct PIN recovers same member');
  PERFORM pg_temp.become(2);
  PERFORM pg_temp.assert_true((SELECT count(*) FROM public.members) = 0, 'old device binding revoked');
  RAISE NOTICE 'PASS cross-dorm RLS, private PIN, grants, PIN lockout and device rebinding';

  PERFORM pg_temp.become(1);
  PERFORM pg_temp.expect_error(format('select public.create_cleaning_task(%L,%L,%L,%L,%L::uuid[])',
    leader#>>'{dorm,id}', leader#>>'{member,id}', '非法排班', '', ARRAY[(leader#>>'{member,id}')::uuid,(other_dorm#>>'{member,id}')::uuid]), '无效或重复');
  subset := public.create_cleaning_task((leader#>>'{dorm,id}')::uuid, (leader#>>'{member,id}')::uuid, '只选舍长', '', ARRAY[(leader#>>'{member,id}')::uuid]);
  PERFORM pg_temp.become(8);
  latest := public.join_or_create_dorm('', leader#>>'{dorm,code}', '最新成员', '5678', false);
  PERFORM pg_temp.become(1);
  details := public.get_dorm_details((leader#>>'{dorm,id}')::uuid);
  result := (SELECT t FROM jsonb_array_elements(details->'tasks') t WHERE t->>'id' = subset->>'id');
  SELECT array_agg((r->>'memberId')::uuid) INTO subset_rosters FROM jsonb_array_elements(result->'rosters') r;
  PERFORM pg_temp.assert_true(cardinality(subset_rosters) = 2 AND subset_rosters @> ARRAY[(leader#>>'{member,id}')::uuid,(latest#>>'{member,id}')::uuid], 'only newcomers append to chosen subset');
  PERFORM pg_temp.expect_error(format('select public.update_task_roster(%L,%L,%L::uuid[])', subset->>'id', leader#>>'{member,id}', ARRAY[(leader#>>'{member,id}')::uuid]), '仅支持');
  PERFORM pg_temp.become(3);
  PERFORM pg_temp.expect_error(format('select public.create_cleaning_task(%L,%L,%L,%L,%L::uuid[])',
    leader#>>'{dorm,id}', b#>>'{member,id}', '室友越权', '', ARRAY[(b#>>'{member,id}')::uuid]), '权限');
  RAISE NOTICE 'PASS roster subset, newcomers, foreign members and nonleader write guards';

  PERFORM pg_temp.become(7);
  poll := public.create_cleaning_poll((leader#>>'{dorm,id}')::uuid, task_id, (a#>>'{member,id}')::uuid, '反对票');
  PERFORM pg_temp.assert_true((poll->>'threshold')::integer = 3, 'six-member threshold is three');
  FOR v_user, v_member IN VALUES (1,(leader#>>'{member,id}')::uuid),(3,(b#>>'{member,id}')::uuid),
    (4,(c#>>'{member,id}')::uuid),(5,(newcomer#>>'{member,id}')::uuid) LOOP
    PERFORM pg_temp.become(v_user);
    result := public.cast_cleaning_vote((poll->>'id')::uuid, v_member, 'DISAGREE');
  END LOOP;
  PERFORM pg_temp.assert_true(result#>>'{poll,status}' = 'REJECTED' AND result#>>'{task,status}' = 'CLEAN', 'impossible-to-pass vote rejected');
  RAISE NOTICE 'PASS rejection restores CLEAN';
  RESET ROLE;
END $$;
\echo 'Cloud PostgreSQL integration checks passed.'

\ir notifications.integration.sql
\ir pushDelivery.integration.sql
\ir pushScheduler.integration.sql
