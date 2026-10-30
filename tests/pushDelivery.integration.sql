-- CI ONLY: included after notifications.integration.sql in a disposable database.
-- The pg_temp helper must already exist, so this file cannot accidentally initialize a real project.
SELECT pg_temp.assert_true(true,'disposable integration fixture is present');
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF; END $$;
\ir ../docs/migrations/20261030_push_delivery.sql
\ir ../docs/migrations/20261030_push_delivery.sql
-- Provider-response fixture only; production allocates these CIDs through JPush's API.
CREATE FUNCTION pg_temp.push_request(job jsonb) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('cid',repeat('a',24)||'-'||(job->>'notificationId'),'platform',jsonb_build_array('android'),
   'audience',jsonb_build_object('registration_id',jsonb_build_array(job->>'registrationId')),
   'notification',jsonb_build_object('android',jsonb_build_object('title','苏宿','alert','打开查看最新状态。',
     'extras',jsonb_build_object('notification_id',job->>'notificationId','dorm_id',job->>'dormId','task_id',job->>'taskId','poll_id',job->>'pollId'))),
   'options',jsonb_build_object('time_to_live',60));
$$;
DO $$
DECLARE leader jsonb; a jsonb; b jsonb; c jsonb; task jsonb; poll jsonb; did uuid; leader_id uuid; member_id uuid;
 device_a uuid:='10000000-0000-4000-8000-000000000001'; device_b uuid:='10000000-0000-4000-8000-000000000002'; device_c uuid:='10000000-0000-4000-8000-000000000003';
 batch jsonb; job jsonb; old_job jsonb; epoch bigint; registration jsonb; report jsonb; first_report uuid; i integer;
BEGIN
 SET LOCAL ROLE authenticated; PERFORM pg_temp.become(1);
 leader:=public.join_or_create_dorm('push-test','','push-leader','5678',true);did:=(leader#>>'{dorm,id}')::uuid;leader_id:=(leader#>>'{member,id}')::uuid;
 PERFORM pg_temp.become(2); a:=public.join_or_create_dorm('',leader#>>'{dorm,code}','push-a','5678',false);member_id:=(a#>>'{member,id}')::uuid;
 PERFORM pg_temp.become(3); b:=public.join_or_create_dorm('',leader#>>'{dorm,code}','push-b','5678',false);
 PERFORM pg_temp.become(4); c:=public.join_or_create_dorm('',leader#>>'{dorm,code}','push-c','5678',false);
 PERFORM pg_temp.become(1);
 task:=public.create_cleaning_task(did,leader_id,'push-task','',ARRAY[leader_id,member_id,(b#>>'{member,id}')::uuid,(c#>>'{member,id}')::uuid]);
 registration:=public.register_push_installation(did,leader_id,device_a,'registrationLeader','0.3.4');
 PERFORM pg_temp.assert_true((registration->>'bindingEpoch')::bigint=1,'first device epoch');
 PERFORM public.register_push_installation(did,leader_id,device_a,repeat('r',256),'0.3.4');
 PERFORM pg_temp.expect_error(format('select public.register_push_installation(%L,%L,%L,%L,%L)',did,leader_id,device_a,repeat('r',257),'0.3.4'),'无效');
 PERFORM pg_temp.expect_error(format('select public.register_push_installation(%L,%L,%L,%L,%L)',did,leader_id,device_a,'bad/rid/','0.3.4'),'无效');
 -- Restore the original route before checking idempotent binding below.
 registration:=public.register_push_installation(did,leader_id,device_a,'registrationLeader','0.3.4');
 epoch:=(registration->>'bindingEpoch')::bigint;
 registration:=public.register_push_installation(did,leader_id,device_a,'registrationLeader','0.3.4');
 PERFORM pg_temp.assert_true((registration->>'bindingEpoch')::bigint=epoch,'identical register is idempotent');
 PERFORM pg_temp.expect_error(format('select public.register_push_installation(%L,%L,%L,%L,%L)',did,member_id,device_b,'registrationOther','0.3.4'),'无权');
 PERFORM pg_temp.expect_error('select * from dorm_private.push_installations','permission denied');
 PERFORM pg_temp.expect_error('select public.claim_push_notifications(10)','permission denied');
 PERFORM pg_temp.expect_error('select public.get_push_dispatch_configuration()','permission denied');
 PERFORM pg_temp.expect_error('select public.authorize_push_dispatch(''guess'')','permission denied');
 PERFORM pg_temp.become(2);
 poll:=public.create_cleaning_poll(did,(task->>'id')::uuid,member_id,'initial held');
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT bool_and(o.status='held') FROM dorm_private.notification_outbox o JOIN public.member_notifications n ON n.id=o.notification_id WHERE n.dorm_id=did),'provider disabled holds new messages');
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(jsonb_array_length(public.claim_push_notifications(10))=0,'disabled provider cannot claim');
 PERFORM public.set_push_delivery_enabled(true);
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT bool_and(o.status='expired') FROM dorm_private.notification_outbox o JOIN public.member_notifications n ON n.id=o.notification_id WHERE n.dorm_id=did),'activation does not replay held history');
 SET LOCAL ROLE authenticated; PERFORM pg_temp.become(3);
 PERFORM public.cast_cleaning_vote((poll->>'id')::uuid,(b#>>'{member,id}')::uuid,'AGREE');
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
 RESET ROLE;
 -- Non-registered recipients must not starve a registered recipient behind them in FIFO.
 UPDATE dorm_private.notification_outbox o SET created_at=now()-interval '1 minute'
   FROM public.member_notifications n WHERE n.id=o.notification_id AND n.dorm_id=did AND n.member_id<>leader_id AND o.status='pending';
 SET LOCAL ROLE service_role;
 batch:=public.claim_push_notifications(1);job:=batch->0;
 PERFORM pg_temp.assert_true(jsonb_array_length(batch)=1 AND job->>'registrationId'='registrationLeader','registered route is not starved');
 PERFORM pg_temp.assert_true(jsonb_array_length(public.claim_push_notifications(50))=0,'active lease cannot be reclaimed');
 PERFORM pg_temp.assert_true(NOT public.validate_push_claim((job->>'notificationId')::uuid,gen_random_uuid()),'wrong claim token rejected');
 PERFORM pg_temp.assert_true(public.persist_push_request((job->>'notificationId')::uuid,gen_random_uuid(),pg_temp.push_request(job)) IS NULL,'wrong lease cannot fix provider CID');
 PERFORM pg_temp.assert_true(public.persist_push_request((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,pg_temp.push_request(job))=pg_temp.push_request(job),'provider CID and payload saved before sending');
 PERFORM pg_temp.assert_true(public.persist_push_request((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,jsonb_set(pg_temp.push_request(job),'{cid}',to_jsonb(repeat('b',24)||'-'||gen_random_uuid())))=pg_temp.push_request(job),'repeated save cannot replace a CID that may already have been accepted');
 PERFORM pg_temp.assert_true(public.finish_push_notification((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,'accepted','12345678901234567890',NULL),'provider acceptance committed');
 PERFORM pg_temp.assert_true(NOT public.finish_push_notification((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,'accepted','12345678901234567890',NULL),'duplicate acknowledgement ignored');
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT read_at IS NULL FROM public.member_notifications WHERE id=(job->>'notificationId')::uuid),'provider acceptance never marks read');
 PERFORM pg_temp.assert_true((SELECT attempts=1 AND status='sent' FROM dorm_private.notification_outbox WHERE notification_id=(job->>'notificationId')::uuid),'one send attempt');
 SET LOCAL ROLE authenticated; PERFORM pg_temp.become(1);
 PERFORM public.complete_cleaning((task->>'id')::uuid,leader_id,'');
 poll:=public.create_cleaning_poll(did,(task->>'id')::uuid,leader_id,'next round');
 SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
 PERFORM pg_temp.become(2);
 PERFORM public.register_push_installation(did,member_id,device_b,'registrationMember','0.3.4');
 SET LOCAL ROLE service_role;
 batch:=public.claim_push_notifications(1);job:=batch->0;
 PERFORM pg_temp.assert_true(job->>'registrationId'='registrationMember','stale previous-round messages cannot consume a current registered route batch');
 PERFORM public.persist_push_request((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,pg_temp.push_request(job));
 PERFORM pg_temp.assert_true(public.finish_push_notification((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,'retry',NULL,'PROVIDER_NETWORK'),'transient retry saved');
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT status='pending' AND next_attempt_at>now() FROM dorm_private.notification_outbox WHERE notification_id=(job->>'notificationId')::uuid),'retry uses backoff');
 -- Keep this retry first and defer other fixture pending entries for deterministic lease tests.
 UPDATE dorm_private.notification_outbox o SET next_attempt_at=now()+interval '1 day' FROM public.member_notifications n WHERE n.id=o.notification_id AND n.dorm_id=did AND o.status='pending';
 UPDATE dorm_private.notification_outbox SET next_attempt_at=now()-interval '1 second' WHERE notification_id=(job->>'notificationId')::uuid;
 SET LOCAL ROLE service_role;old_job:=job;job:=public.claim_push_notifications(1)->0;
 PERFORM pg_temp.assert_true(job->>'claimToken'<>old_job->>'claimToken','retry receives a new claim nonce');
 PERFORM pg_temp.assert_true(job->'providerRequest'=pg_temp.push_request(old_job),'network retry retains the exact provider CID and payload');
 PERFORM pg_temp.assert_true(NOT public.finish_push_notification((old_job->>'notificationId')::uuid,(old_job->>'claimToken')::uuid,'accepted','123',NULL),'old claim cannot ack new lease');
 PERFORM public.finish_push_notification((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,'invalid_token',NULL,'PROVIDER_NO_TARGET');
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT NOT active FROM dorm_private.push_installations WHERE id=device_b),'permanent token failure revokes device');
 SET LOCAL ROLE authenticated;PERFORM pg_temp.become(2);
 PERFORM public.register_push_installation(did,member_id,device_b,'registrationRotated','0.3.4');
 RESET ROLE;
 UPDATE dorm_private.notification_outbox o SET next_attempt_at=NULL FROM public.member_notifications n WHERE n.id=o.notification_id AND n.dorm_id=did AND o.status='pending';
 SET LOCAL ROLE service_role;job:=public.claim_push_notifications(1)->0;
 PERFORM pg_temp.assert_true(job IS NOT NULL,'current assignment can be claimed');
 SET LOCAL ROLE authenticated;PERFORM pg_temp.become(7);
 PERFORM public.join_or_create_dorm('',leader#>>'{dorm,code}','push-a','5678',false);
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(NOT public.validate_push_claim((job->>'notificationId')::uuid,(job->>'claimToken')::uuid),'rebinding invalidates in-flight old-device claim');
 SET LOCAL ROLE authenticated;PERFORM pg_temp.become(2);
 PERFORM pg_temp.expect_error(format('select public.register_push_installation(%L,%L,%L,%L,%L)',did,member_id,device_c,'registrationNew','0.3.4'),'无权');
 PERFORM pg_temp.become(7);
 registration:=public.register_push_installation(did,member_id,device_c,'registrationNew','0.3.4');epoch:=(registration->>'bindingEpoch')::bigint;
 registration:=public.register_push_installation(did,member_id,device_c,'registrationNewRotated','0.3.4');
 PERFORM pg_temp.assert_true((registration->>'bindingEpoch')::bigint=epoch+1,'Token rotation changes binding epoch');
 PERFORM pg_temp.become(2);PERFORM public.unregister_push_installation(device_c);
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT active FROM dorm_private.push_installations WHERE id=device_c),'late old-device logout cannot revoke new identity');
 SET LOCAL ROLE authenticated;PERFORM pg_temp.become(7);PERFORM public.unregister_push_installation(device_c);
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT NOT active FROM dorm_private.push_installations WHERE id=device_c),'current-device logout revokes binding');
 -- Exhausted leases fail instead of retrying indefinitely; stale business messages expire.
 UPDATE dorm_private.notification_outbox o SET status='sending',attempts=6,lease_until=now()-interval '1 second',claim_token=gen_random_uuid()
   FROM public.member_notifications n WHERE n.id=o.notification_id AND n.dorm_id=did AND o.status='pending';
 SET LOCAL ROLE service_role;PERFORM public.claim_push_notifications(10);RESET ROLE;
 PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM dorm_private.notification_outbox o JOIN public.member_notifications n ON n.id=o.notification_id WHERE n.dorm_id=did AND o.status='sending'),'max-attempt leases finalized');

 SET LOCAL ROLE authenticated;PERFORM pg_temp.become(1);
 report:=jsonb_build_object('schemaVersion',1,'appVersion','0.3.4','buildVersion','7','platform','android','osVersion','34',
  'generatedAt',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'entries',jsonb_build_array(jsonb_build_object('id','abcdef0123456789','at',to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'level','error','category','sync','code','NETWORK','fatal',false,'appVersion','0.3.3','buildVersion','6',
    'frames',jsonb_build_array(jsonb_build_object('file','DormContext.tsx','line',123,'column',5)))));
 first_report:=(public.submit_diagnostic_report(report)->>'reportId')::uuid;
 PERFORM pg_temp.assert_true((public.submit_diagnostic_report(report)->>'reportId')::uuid=first_report,'report retry is idempotent');
 PERFORM pg_temp.expect_error(format('select public.submit_diagnostic_report(%L::jsonb)',report||'{"pin":"1234"}'::jsonb),'不允许');
 PERFORM pg_temp.expect_error(format('select public.submit_diagnostic_report(%L::jsonb)',jsonb_set(report,'{entries,0,message}','"raw user data"')),'无效');
 PERFORM pg_temp.expect_error(format('select public.submit_diagnostic_report(%L::jsonb)',jsonb_set(report,'{platform}','null')),'无效');
 PERFORM pg_temp.expect_error(format('select public.submit_diagnostic_report(%L::jsonb)',jsonb_set(report,'{entries,0,frames,0,file}','"secret-token"')),'无效');
 PERFORM pg_temp.expect_error('select * from dorm_private.diagnostic_reports','permission denied');
 FOR i IN 1..5 LOOP
   PERFORM public.submit_diagnostic_report(jsonb_set(report,'{entries,0,id}',to_jsonb(lpad(to_hex(i),16,'0'))));
 END LOOP;
 PERFORM pg_temp.expect_error(format('select public.submit_diagnostic_report(%L::jsonb)',jsonb_set(report,'{entries,0,id}','"fedcba0123456789"')),'过于频繁');
 PERFORM pg_temp.assert_true((public.submit_diagnostic_report(report)->>'reportId')::uuid=first_report,'idempotent report retry does not consume quota');
 SET LOCAL ROLE anon;
 PERFORM pg_temp.expect_error('select public.unregister_push_installation(''10000000-0000-4000-8000-000000000001'')','permission denied');
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT count(*) FROM dorm_private.diagnostic_reports WHERE auth_user_id='00000000-0000-0000-0000-000000000001')=6,'only validated reports were saved');
END $$;

DO $$
DECLARE leader jsonb; member jsonb; task jsonb; poll jsonb; did uuid; lid uuid; mid uuid; job jsonb; nid uuid;
 device uuid:='10000000-0000-4000-8000-000000000004';
BEGIN
 SET LOCAL ROLE authenticated;PERFORM pg_temp.become(1);
 leader:=public.join_or_create_dorm('push-read-and-epoch','','read-leader','5678',true);
 did:=(leader#>>'{dorm,id}')::uuid;lid:=(leader#>>'{member,id}')::uuid;
 PERFORM public.register_push_installation(did,lid,device,'readLeaderRegistration','0.3.4');
 PERFORM pg_temp.become(2);member:=public.join_or_create_dorm('',leader#>>'{dorm,code}','read-member','5678',false);mid:=(member#>>'{member,id}')::uuid;
 PERFORM pg_temp.become(1);task:=public.create_cleaning_task(did,lid,'read-task','',ARRAY[lid,mid]);
 PERFORM pg_temp.become(2);poll:=public.create_cleaning_poll(did,(task->>'id')::uuid,mid,'one vote approves');
 SET CONSTRAINTS ALL IMMEDIATE;SET CONSTRAINTS ALL DEFERRED;
 PERFORM pg_temp.become(1);
 SELECT id INTO nid FROM public.member_notifications WHERE dorm_id=did AND member_id=lid AND poll_id=(poll->>'id')::uuid;
 PERFORM public.mark_notification_read(nid);
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(jsonb_array_length(public.claim_push_notifications(50))=0,'already read message is not delivered as a late system reminder');
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT status='expired' FROM dorm_private.notification_outbox WHERE notification_id=nid),'read message retires its pending push');

 SET LOCAL ROLE authenticated;PERFORM pg_temp.become(1);
 PERFORM public.complete_cleaning((task->>'id')::uuid,lid,'');
 PERFORM public.create_cleaning_poll(did,(task->>'id')::uuid,lid,'next assignment');
 SET CONSTRAINTS ALL IMMEDIATE;SET CONSTRAINTS ALL DEFERRED;
 PERFORM pg_temp.become(2);PERFORM public.register_push_installation(did,mid,device,'beforeTokenRotation','0.3.4');
 SET LOCAL ROLE service_role;job:=public.claim_push_notifications(1)->0;
 PERFORM pg_temp.assert_true(job IS NOT NULL,'new member message ready');
 PERFORM public.persist_push_request((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,pg_temp.push_request(job));
 PERFORM public.finish_push_notification((job->>'notificationId')::uuid,(job->>'claimToken')::uuid,'retry',NULL,'PROVIDER_NETWORK');
 SET LOCAL ROLE authenticated;PERFORM public.register_push_installation(did,mid,device,'afterTokenRotation','0.3.4');
 RESET ROLE;
 UPDATE dorm_private.notification_outbox o SET next_attempt_at=now()+interval '1 day' FROM public.member_notifications n WHERE n.id=o.notification_id AND o.status='pending';
 UPDATE dorm_private.notification_outbox SET next_attempt_at=NULL WHERE notification_id=(job->>'notificationId')::uuid;
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(jsonb_array_length(public.claim_push_notifications(1))=0,'CID from old device epoch is never reused for a different registration');
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT status='expired' AND last_error_code='REQUEST_BINDING_CHANGED' FROM dorm_private.notification_outbox WHERE notification_id=(job->>'notificationId')::uuid),'token rotation retires ambiguous old provider request');
END $$;

-- Stub the optional Vault view only inside this disposable CI fixture; no real secret is used.
CREATE SCHEMA vault;
CREATE TABLE vault.decrypted_secrets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,decrypted_secret text,created_at timestamptz DEFAULT now());
INSERT INTO vault.decrypted_secrets(name,decrypted_secret) VALUES('susu_push_dispatch_secret',repeat('d',64)),('susu_jpush_app_key',repeat('a',24)),('susu_jpush_master_secret',repeat('b',24));
UPDATE dorm_private.push_delivery_config SET mode='test',test_registration_ids=ARRAY['registrationLeader'];
SET ROLE service_role;
SELECT pg_temp.assert_true(public.authorize_push_dispatch(repeat('d',64)),'scheduler secret checked in database');
SELECT pg_temp.assert_true(NOT public.authorize_push_dispatch(repeat('x',64)),'wrong scheduler secret rejected');
SELECT pg_temp.assert_true(public.get_push_dispatch_configuration()->>'mode'='test','worker can retrieve server-only Vault configuration');
RESET ROLE;
\echo 'Push delivery and diagnostic report checks passed.'
