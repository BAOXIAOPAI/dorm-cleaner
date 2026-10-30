-- CI ONLY, after pushDelivery.integration.sql, in a disposable PostgreSQL database.
SELECT pg_temp.assert_true(true,'disposable scheduler integration fixture is present');
CREATE SCHEMA net;
CREATE TABLE net.test_requests(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,url text,body jsonb,headers jsonb,timeout_ms integer);
CREATE FUNCTION net.http_post(url text,body jsonb DEFAULT '{}'::jsonb,params jsonb DEFAULT '{}'::jsonb,headers jsonb DEFAULT '{}'::jsonb,timeout_milliseconds integer DEFAULT 5000) RETURNS bigint
LANGUAGE sql AS $$ INSERT INTO net.test_requests(url,body,headers,timeout_ms) VALUES(url,body,headers,timeout_milliseconds) RETURNING id; $$;
\ir ../supabase/migrations/20261030054737_push_scheduler_gate.sql
\ir ../supabase/migrations/20261030054737_push_scheduler_gate.sql
DO $$
DECLARE project text:='abcdefghijklmnopqrst'; request_id bigint; saved text;
BEGIN
 UPDATE dorm_private.push_delivery_config SET enabled=false,mode='production';
 PERFORM pg_temp.assert_true(dorm_private.dispatch_push_notifications(project) IS NULL,'disabled transport performs no HTTP');
 UPDATE dorm_private.push_delivery_config SET enabled=true,mode=NULL;
 PERFORM pg_temp.assert_true(dorm_private.dispatch_push_notifications(project) IS NULL,'missing mode performs no HTTP even when enabled');
 UPDATE dorm_private.push_delivery_config SET mode='test',test_registration_ids='{}';
 PERFORM pg_temp.assert_true(dorm_private.dispatch_push_notifications(project) IS NULL,'test mode without explicit device allowlist performs no HTTP');
 UPDATE dorm_private.push_delivery_config SET mode='production';
 UPDATE vault.decrypted_secrets SET decrypted_secret=NULL WHERE name='susu_jpush_master_secret' RETURNING repeat('b',24) INTO saved;
 PERFORM pg_temp.assert_true(dorm_private.dispatch_push_notifications(project) IS NULL,'missing provider secret performs no HTTP');
 UPDATE vault.decrypted_secrets SET decrypted_secret=saved WHERE name='susu_jpush_master_secret';
 PERFORM pg_temp.assert_true((SELECT count(*) FROM net.test_requests)=0,'all unconfigured gates left network untouched');
 request_id:=dorm_private.dispatch_push_notifications(project);
 PERFORM pg_temp.assert_true(request_id IS NOT NULL,'configured production route invokes worker');
 PERFORM pg_temp.assert_true((SELECT url='https://abcdefghijklmnopqrst.supabase.co/functions/v1/push-dispatch'
   AND body='{}'::jsonb AND timeout_ms=120000 AND headers->>'Authorization'='Bearer '||repeat('d',64)
   FROM net.test_requests WHERE id=request_id),'worker request uses Vault dispatch authorization and lease-compatible timeout');
 UPDATE dorm_private.push_delivery_config SET mode='test',test_registration_ids=ARRAY['registrationLeader'];
 PERFORM pg_temp.assert_true(dorm_private.dispatch_push_notifications(project)>request_id,'configured test route invokes worker');
 PERFORM pg_temp.expect_error('select dorm_private.dispatch_push_notifications(''https://attacker.example'')','Invalid Supabase project reference');
 SET LOCAL ROLE authenticated;
 PERFORM pg_temp.expect_error('select dorm_private.dispatch_push_notifications(''abcdefghijklmnopqrst'')','permission denied');
 SET LOCAL ROLE anon;
 PERFORM pg_temp.expect_error('select dorm_private.dispatch_push_notifications(''abcdefghijklmnopqrst'')','permission denied');
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.expect_error('select dorm_private.dispatch_push_notifications(''abcdefghijklmnopqrst'')','permission denied');
 RESET ROLE;
 UPDATE dorm_private.push_delivery_config SET enabled=false,mode=NULL,test_registration_ids='{}';
END $$;
\echo 'Push scheduler gate checks passed.'
