\set ON_ERROR_STOP on
-- Run after cvm.integration.sql, only in the disposable CI database.
BEGIN;
DO $$ BEGIN IF current_database()<>'susu_cvm_ci' THEN
  RAISE EXCEPTION 'Disposable CI database only'; END IF; END $$;
CREATE OR REPLACE FUNCTION pg_temp.assert_true(ok boolean,msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'TEST FAILED: %',msg; END IF; END $$;
DO $$
DECLARE d uuid; t uuid; p uuid; a uuid; b uuid; newcomer uuid; n uuid; result jsonb; subject text:=gen_random_uuid()::text;
BEGIN
  INSERT INTO public.dorm_groups(name,code) VALUES('Reminder regression','RMD123') RETURNING id INTO d;
  INSERT INTO public.members(dorm_id,name,role) VALUES(d,'A','LEADER') RETURNING id INTO a;
  INSERT INTO public.members(dorm_id,name,role) VALUES(d,'B','MEMBER') RETURNING id INTO b;
  INSERT INTO public.members(dorm_id,name,role) VALUES(d,'New','MEMBER') RETURNING id INTO newcomer;
  INSERT INTO public.tasks(dorm_id,title,status) VALUES(d,'Private task','VOTING') RETURNING id INTO t;
  INSERT INTO public.polls(dorm_id,task_id,initiator_id,target_member_id,threshold,eligible_member_ids,created_at,expires_at)
    VALUES(d,t,a,a,2,ARRAY[a,b],now()-interval '12 hours'+interval '1 second',now()+interval '12 hours') RETURNING id INTO p;
  PERFORM pg_temp.assert_true(dorm_private.remind_pending_voters()=0,'no halfway reminder before 12 hours');
  UPDATE public.polls SET created_at=now()-interval '12 hours' WHERE id=p;
  result:=public.maintain_notifications();
  PERFORM pg_temp.assert_true((result->>'reminded')::int=2,'maintenance runs halfway reminders at boundary');
  PERFORM pg_temp.assert_true(dorm_private.remind_pending_voters()=0,'halfway stage is idempotent');
  PERFORM pg_temp.assert_true((SELECT count(*)=2 FROM public.member_notifications WHERE poll_id=p AND kind='POLL_REMINDER'),'only frozen eligible members notified');
  PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM public.member_notifications WHERE poll_id=p AND kind='POLL_REMINDER' AND member_id=newcomer),'newcomer excluded');
  SELECT id INTO n FROM public.member_notifications WHERE poll_id=p AND kind='POLL_REMINDER' AND member_id=a;
  PERFORM pg_temp.assert_true(dorm_private.push_message_is_current(n),'unread active reminder is current');
  PERFORM cvm_auth.issue_session(repeat('e',64));
  subject:=cvm_auth.authenticate(repeat('e',64))->>'subject';
  INSERT INTO dorm_private.member_sessions(environment,auth_subject,member_id) VALUES('susu-cvm-test',subject,a);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',subject,'aud','susu-cvm-test','role','anon','is_anonymous',true,'exp',extract(epoch FROM now()+interval '1 hour')::bigint)::text,true);
  SET LOCAL ROLE anon;
  result:=public.read_member_messages(d,a,n);
  RESET ROLE;
  PERFORM pg_temp.assert_true(result#>>'{items,0,kind}'='POLL_STARTED','0.3.8 inbox receives supported kind');
  PERFORM pg_temp.assert_true(result#>>'{items,0,title}'='投票还没结束','reminder title preserved');
  PERFORM pg_temp.assert_true((result#>>'{items,0,id}')::uuid=n,'reminder routing ID preserved');
  PERFORM pg_temp.assert_true((SELECT kind='POLL_REMINDER' FROM public.member_notifications WHERE id=n),'internal kind remains unchanged');

  INSERT INTO public.poll_votes(poll_id,member_id,decision) VALUES(p,a,'AGREE');
  PERFORM pg_temp.assert_true(NOT dorm_private.push_message_is_current(n),'queued reminder becomes stale after voting');
  UPDATE public.polls SET expires_at=now()+interval '2 hours'+interval '1 second' WHERE id=p;
  PERFORM pg_temp.assert_true(dorm_private.remind_pending_voters()=0,'no final reminder before final boundary');
  UPDATE public.polls SET expires_at=now()+interval '2 hours' WHERE id=p;
  PERFORM pg_temp.assert_true(dorm_private.remind_pending_voters()=1,'final stage excludes voter');
  PERFORM pg_temp.assert_true(dorm_private.remind_pending_voters()=0,'final stage is idempotent');
  PERFORM pg_temp.assert_true((SELECT count(*)=3 FROM dorm_private.notification_outbox o JOIN public.member_notifications n ON n.id=o.notification_id WHERE n.poll_id=p AND n.kind='POLL_REMINDER'),'each reminder has exactly one outbox entry');
  PERFORM pg_temp.assert_true((SELECT count(*)=2 FROM dorm_private.notification_events WHERE poll_id=p AND kind='POLL_REMINDER'),'exactly two staged events');
  SELECT id INTO n FROM public.member_notifications WHERE poll_id=p AND member_id=b AND kind='POLL_REMINDER' ORDER BY created_at,id LIMIT 1;
  UPDATE public.member_notifications SET read_at=now() WHERE id=n;
  PERFORM pg_temp.assert_true(NOT dorm_private.push_message_is_current(n),'read reminder is stale');
  UPDATE public.member_notifications SET read_at=NULL WHERE id=n;
  UPDATE public.polls SET expires_at=now() WHERE id=p;
  PERFORM pg_temp.assert_true(NOT dorm_private.push_message_is_current(n),'expired reminder is stale');
  PERFORM pg_temp.assert_true(dorm_private.remind_pending_voters()=0,'expired poll creates no reminders');
  -- Use the expiry path, which correctly requires no fabricated user session.
  UPDATE public.polls SET status='REJECTED' WHERE id=p;
  UPDATE public.polls SET expires_at=now()+interval '1 hour' WHERE id=p;
  PERFORM pg_temp.assert_true(NOT dorm_private.push_message_is_current(n),'resolved reminder is stale');
  PERFORM pg_temp.assert_true(dorm_private.remind_pending_voters()=0,'resolved poll creates no reminders');
  -- A poll closed before either stage must not create any reminder events.
  INSERT INTO public.tasks(dorm_id,title) VALUES(d,'Closed fixture') RETURNING id INTO t;
  INSERT INTO public.polls(dorm_id,task_id,initiator_id,target_member_id,threshold,eligible_member_ids,status,created_at,expires_at)
    VALUES(d,t,a,a,2,ARRAY[a,b],'REJECTED',now()-interval '23 hours',now()+interval '1 hour') RETURNING id INTO p;
  PERFORM pg_temp.assert_true(dorm_private.remind_pending_voters()=0,'closed poll without stage markers is excluded');
  PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM dorm_private.notification_events WHERE poll_id=p AND kind='POLL_REMINDER'),'no reminder event for resolved poll');
  PERFORM pg_temp.assert_true(NOT has_function_privilege('anon','dorm_private.remind_pending_voters()','EXECUTE')
    AND NOT has_function_privilege('authenticated','dorm_private.remind_pending_voters()','EXECUTE')
    AND NOT has_function_privilege('service_role','dorm_private.remind_pending_voters()','EXECUTE'),'only maintenance owner can generate reminders');
  RAISE NOTICE 'PASS staged reminder boundaries, frozen recipients, idempotency, stale suppression and permissions';
END $$;
ROLLBACK;
