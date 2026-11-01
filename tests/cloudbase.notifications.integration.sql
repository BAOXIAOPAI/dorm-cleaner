\set ON_ERROR_STOP on
-- ONLY a fresh disposable PostgreSQL database. Includes identity/RLS fixtures.
\ir cloudbase.business.integration.sql
CREATE ROLE service_role NOLOGIN;
\ir ../cloudbase/migrations/20261101101000_manual_task_rosters.sql
\ir ../cloudbase/migrations/20261101111500_notification_delivery.sql
\ir ../cloudbase/migrations/20261101113900_notification_health.sql
DO $$
DECLARE leader jsonb; a jsonb; b jsonb; did uuid; lid uuid; aid uuid; bid uuid; task jsonb; poll jsonb;
 job jsonb; old_job jsonb; batch jsonb; request jsonb; active_device uuid:=gen_random_uuid();
BEGIN
 SET LOCAL ROLE anon; PERFORM pg_temp.become(31);
 leader:=public.join_or_create_dorm('notification-test','','leader','5678',true);
 did:=(leader#>>'{dorm,id}')::uuid; lid:=(leader#>>'{member,id}')::uuid;
 PERFORM pg_temp.become(32); a:=public.join_or_create_dorm('',leader#>>'{dorm,code}','a','5678',false); aid:=(a#>>'{member,id}')::uuid;
 PERFORM pg_temp.become(33); b:=public.join_or_create_dorm('',leader#>>'{dorm,code}','b','5678',false); bid:=(b#>>'{member,id}')::uuid;
 PERFORM public.register_push_installation(did,bid,gen_random_uuid(),'registrationOther','0.3.6');
 PERFORM pg_temp.become(31);
 task:=public.create_cleaning_task(did,lid,'notification task','',ARRAY[lid,aid,bid]);
 PERFORM public.register_push_installation(did,lid,active_device,'registrationTest','0.3.6');
 PERFORM pg_temp.become(32); poll:=public.create_cleaning_poll(did,(task->>'id')::uuid,aid,'first');
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
 PERFORM pg_temp.expect_error('select public.claim_push_notifications(8)','permission denied');
 PERFORM pg_temp.expect_error('select public.maintain_notifications()','permission denied');
 PERFORM pg_temp.expect_error('select public.set_push_delivery_enabled(true)','permission denied');
 RESET ROLE;
 PERFORM pg_temp.assert_true(EXISTS(SELECT 1 FROM dorm_private.notification_outbox o JOIN public.member_notifications n ON n.id=o.notification_id WHERE n.dorm_id=did AND o.status='held'),'disabled messages held');
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(public.claim_push_notifications(8)='[]'::jsonb,'disabled claims empty');
 PERFORM pg_temp.expect_error('select public.set_push_delivery_enabled(true)','mode or test devices');
 RESET ROLE;
 UPDATE dorm_private.push_delivery_config SET mode='test',test_registration_ids=ARRAY['registrationTest'];
 SET LOCAL ROLE service_role; PERFORM public.set_push_delivery_enabled(true); RESET ROLE;
 PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM dorm_private.notification_outbox WHERE status='held'),'activation retires historical push backlog');
 -- Only the push envelope expires; the personal message remains visible.
 PERFORM pg_temp.assert_true(EXISTS(SELECT 1 FROM public.member_notifications WHERE dorm_id=did AND poll_id=(poll->>'id')::uuid),'personal history retained');
 SET LOCAL ROLE anon; PERFORM pg_temp.become(31);
 PERFORM public.resolve_cleaning_poll((poll->>'id')::uuid,lid,false);
 PERFORM pg_temp.become(32); poll:=public.create_cleaning_poll(did,(task->>'id')::uuid,aid,'second');
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
 SET LOCAL ROLE service_role; batch:=public.claim_push_notifications(1); job:=batch->0;
 PERFORM pg_temp.assert_true(job->>'registrationId'='registrationTest','allowlist filters before limit');
 PERFORM pg_temp.assert_true(public.claim_push_notifications(8)='[]'::jsonb,'no duplicate claim or unlisted test sends');
 PERFORM pg_temp.assert_true(NOT public.validate_push_claim((job->>'notificationId')::uuid,gen_random_uuid()),'wrong lease rejected');
 request:=jsonb_build_object('cid',repeat('a',24)||'-'||gen_random_uuid(),
  'audience',jsonb_build_object('registration_id',jsonb_build_array(job->>'registrationId')),
  'notification',jsonb_build_object('android',jsonb_build_object('extras',jsonb_build_object(
   'notification_id',job->>'notificationId','dorm_id',job->>'dormId','task_id',job->>'taskId','poll_id',job->>'pollId'))));
 PERFORM pg_temp.assert_true(public.persist_push_request((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,request)=request,'persist CID before send');
 PERFORM public.finish_push_notification((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,'retry',NULL,'PROVIDER_NETWORK');
 RESET ROLE;
 UPDATE dorm_private.notification_outbox SET next_attempt_at=now()-interval '1 second' WHERE notification_id=(job->>'notificationId')::uuid;
 SET LOCAL ROLE service_role; old_job:=job; job:=public.claim_push_notifications(1)->0;
 PERFORM pg_temp.assert_true(job->'providerRequest'=request,'retry retains CID');
 PERFORM pg_temp.assert_true(NOT public.finish_push_notification((old_job->>'notificationId')::uuid,(old_job->>'claimToken')::uuid,'accepted','123',NULL),'old lease cannot acknowledge retry');
 PERFORM pg_temp.assert_true(public.finish_push_notification((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,'accepted','123',NULL),'acceptance committed');
 PERFORM pg_temp.assert_true(NOT public.finish_push_notification((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,'accepted','123',NULL),'duplicate ack ignored');
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT read_at IS NULL FROM public.member_notifications WHERE id=(job->>'notificationId')::uuid),'acceptance not read');
 -- Change the test route; a new claim cannot send to a removed allowlist entry.
 UPDATE dorm_private.push_delivery_config SET test_registration_ids=ARRAY['registrationOther'];
 SET LOCAL ROLE service_role; job:=public.claim_push_notifications(8)->0;
 PERFORM pg_temp.assert_true(job->>'registrationId'='registrationOther','other device can be enabled independently');
 SET LOCAL ROLE anon; PERFORM pg_temp.become(34);
 PERFORM public.join_or_create_dorm('',leader#>>'{dorm,code}','b','5678',false);
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(NOT public.validate_push_claim((job->>'notificationId')::uuid,(job->>'claimToken')::uuid),'PIN rebinding revokes old device claim');
 SET LOCAL ROLE anon; PERFORM pg_temp.become(34);
 PERFORM public.register_push_installation(did,bid,gen_random_uuid(),'registrationOther','0.3.6');
 PERFORM public.cast_cleaning_vote((poll->>'id')::uuid,bid,'DISAGREE');
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(public.claim_push_notifications(8)='[]'::jsonb,'already voted members receive no old voting prompt');
 RESET ROLE;
 UPDATE public.polls SET expires_at=now()-interval '1 second' WHERE id=(poll->>'id')::uuid;
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true((public.maintain_notifications()->>'expiredDorms')::integer>=1,'server expires polls while clients closed');
 PERFORM pg_temp.assert_true((public.maintain_notifications()->>'cleaned')::boolean=false,'daily cleanup is not repeated on every timer');
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT maintenance_last_run_at IS NOT NULL FROM dorm_private.push_delivery_config WHERE singleton),'successful scheduler maintenance updates private health timestamp');
 PERFORM pg_temp.assert_true((SELECT status='REJECTED' FROM public.polls WHERE id=(poll->>'id')::uuid),'timeout settled');
 PERFORM pg_temp.assert_true(EXISTS(SELECT 1 FROM public.member_notifications WHERE poll_id=(poll->>'id')::uuid AND kind='POLL_EXPIRED'),'timeout creates personal messages');
 SET LOCAL ROLE service_role; PERFORM public.set_push_delivery_enabled(false);
 RESET ROLE;
 RAISE NOTICE 'PASS CloudBase delivery permissions, history, allowlist, leases, retries, rebinding and maintenance';
END $$;
