-- CI ONLY, after pushDelivery.integration.sql, in a disposable PostgreSQL database.
SELECT pg_temp.assert_true(true,'disposable scheduler integration fixture is present');
CREATE SCHEMA net;
CREATE TABLE net.http_request_queue(headers jsonb);
CREATE TABLE net._http_response(content text);
-- Deliberately keep the hosted platform's broad ACLs. Security cannot depend on revoking them.
GRANT ALL ON net.http_request_queue,net._http_response TO PUBLIC,anon,authenticated;
CREATE TABLE net.test_requests(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,url text,body jsonb,headers jsonb,timeout_ms integer);
CREATE FUNCTION net.http_post(url text,body jsonb DEFAULT '{}'::jsonb,params jsonb DEFAULT '{}'::jsonb,headers jsonb DEFAULT '{}'::jsonb,timeout_milliseconds integer DEFAULT 5000) RETURNS bigint
LANGUAGE sql AS $$ INSERT INTO net.test_requests(url,body,headers,timeout_ms) VALUES(url,body,headers,timeout_milliseconds) RETURNING id; $$;
\ir ../supabase/migrations/20261030054737_push_scheduler_gate.sql
\ir ../supabase/migrations/20261030054737_push_scheduler_gate.sql
\ir ../supabase/migrations/20261030102750_push_dispatch_one_use_tokens.sql
\ir ../supabase/migrations/20261030102750_push_dispatch_one_use_tokens.sql

CREATE FUNCTION pg_temp.sign_dispatch_token(p_second bigint,p_nonce uuid,p_action text DEFAULT 'dispatch',p_secret text DEFAULT repeat('d',64)) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT 'v1.'||p_second||'.'||p_nonce||'.'||encode(extensions.hmac('v1.'||p_second||'.'||p_nonce||':'||p_action,p_secret,'sha256'),'hex');
$$;
DO $$
DECLARE stamp bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint; token text; wrong text; expired_nonce uuid;
BEGIN
 PERFORM pg_temp.assert_true(has_table_privilege('anon','net.http_request_queue','SELECT')
   AND has_table_privilege('authenticated','net._http_response','SELECT'),'platform HTTP table ACLs remain broad and are not the security boundary');
 PERFORM pg_temp.assert_true((SELECT relrowsecurity FROM pg_class WHERE oid='dorm_private.dispatch_token_uses'::regclass),'nonce table has RLS');
 PERFORM pg_temp.assert_true(NOT has_table_privilege('anon','dorm_private.dispatch_token_uses','SELECT')
   AND NOT has_table_privilege('authenticated','dorm_private.dispatch_token_uses','INSERT')
   AND NOT has_table_privilege('service_role','dorm_private.dispatch_token_uses','SELECT'),'nonce records are private even from the worker role');

 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(repeat('d',64),'dispatch'),'legacy static secret is no longer accepted');
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(NULL,'dispatch'),'null token rejects');
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch('v1.not-valid','dispatch'),'malformed token rejects');
 token:=pg_temp.sign_dispatch_token(stamp,gen_random_uuid());
 wrong:=left(token,length(token)-1)||CASE WHEN right(token,1)='0' THEN '1' ELSE '0' END;
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(wrong,'dispatch'),'tampered HMAC rejects');
 PERFORM pg_temp.assert_true(public.authorize_push_dispatch(token,'dispatch'),'fresh signed dispatch token authorizes');
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(token,'dispatch'),'same token cannot authorize twice');
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(pg_temp.sign_dispatch_token(stamp-121,gen_random_uuid()),'dispatch'),'expired token rejects');
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(pg_temp.sign_dispatch_token(stamp+30,gen_random_uuid()),'dispatch'),'future token rejects');
 PERFORM pg_temp.assert_true(public.authorize_push_dispatch(pg_temp.sign_dispatch_token(stamp+4,gen_random_uuid()),'dispatch'),'small positive clock skew is allowed');
 token:=pg_temp.sign_dispatch_token(stamp,gen_random_uuid(),'validate-provider');
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(token,'dispatch'),'preflight token cannot dispatch');
 PERFORM pg_temp.assert_true(public.authorize_push_dispatch(token,'validate-provider'),'wrong action did not consume the genuine token');
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(token,'validate-provider'),'preflight token is also one-use');
 RESET ROLE;

 token:=dorm_private.create_push_dispatch_token('dispatch');
 UPDATE vault.decrypted_secrets SET decrypted_secret=repeat('x',64) WHERE name='susu_push_dispatch_secret';
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(token,'dispatch'),'rotating the Vault key invalidates earlier tokens');
 RESET ROLE;
 token:=dorm_private.create_push_dispatch_token('dispatch');
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(public.authorize_push_dispatch(token,'dispatch'),'rotated key signs new usable tokens');
 RESET ROLE;
 UPDATE vault.decrypted_secrets SET decrypted_secret=repeat('d',64) WHERE name='susu_push_dispatch_secret';

 expired_nonce:=gen_random_uuid();
 INSERT INTO dorm_private.dispatch_token_uses(nonce,action,issued_at,used_at) VALUES(expired_nonce,'dispatch',now()-interval '11 minutes',now()-interval '11 minutes');
 PERFORM dorm_private.cleanup_observability();
 PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM dorm_private.dispatch_token_uses d WHERE d.nonce=expired_nonce),'cleanup removes expired nonce history');
 PERFORM pg_temp.assert_true((SELECT count(*) FROM dorm_private.dispatch_token_uses)>=4,'cleanup retains recent replay guards');
END $$;

DO $$
DECLARE project text:='abcdefghijklmnopqrst'; request_id bigint; token text; saved text; before_outbox bigint;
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
 PERFORM pg_temp.assert_true(dorm_private.validate_push_provider(project) IS NULL,'unconfigured provider preflight performs no HTTP');
 UPDATE vault.decrypted_secrets SET decrypted_secret=saved WHERE name='susu_jpush_master_secret';
 UPDATE vault.decrypted_secrets SET decrypted_secret=NULL WHERE name='susu_push_dispatch_secret';
 PERFORM pg_temp.assert_true(dorm_private.dispatch_push_notifications(project) IS NULL,'missing signing key performs no HTTP');
 UPDATE vault.decrypted_secrets SET decrypted_secret=repeat('d',64) WHERE name='susu_push_dispatch_secret';
 PERFORM pg_temp.assert_true((SELECT count(*) FROM net.test_requests)=0,'all unconfigured gates left network untouched');

 request_id:=dorm_private.dispatch_push_notifications(project);
 PERFORM pg_temp.assert_true(request_id IS NOT NULL,'configured production route invokes worker');
 PERFORM pg_temp.assert_true((SELECT url='https://abcdefghijklmnopqrst.supabase.co/functions/v1/push-dispatch'
   AND body='{"action":"dispatch"}'::jsonb AND timeout_ms=120000
   AND headers->>'Authorization' ~ '^Bearer v1\.[0-9]{10,12}\.[a-f0-9-]{36}\.[a-f0-9]{64}$'
   AND position(repeat('d',64) IN headers::text)=0 AND position(repeat('b',24) IN headers::text)=0
   FROM net.test_requests WHERE id=request_id),'HTTP queue contains a signed token, never a signing or provider secret');
 SELECT substring(headers->>'Authorization' FROM 8) INTO token FROM net.test_requests WHERE id=request_id;
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(public.authorize_push_dispatch(token,'dispatch'),'queued scheduler token passes the real authorizer');
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(token,'dispatch'),'queued scheduler token cannot replay');
 RESET ROLE;
 UPDATE dorm_private.push_delivery_config SET mode='test',test_registration_ids=ARRAY['registrationLeader'];
 PERFORM pg_temp.assert_true(dorm_private.dispatch_push_notifications(project)>request_id,'configured test route invokes worker');

 UPDATE dorm_private.push_delivery_config SET enabled=false,mode=NULL,test_registration_ids='{}';
 SELECT count(*) INTO before_outbox FROM dorm_private.notification_outbox;
 request_id:=dorm_private.validate_push_provider(project);
 PERFORM pg_temp.assert_true(request_id IS NOT NULL,'credential-only preflight works while delivery and mode are disabled');
 PERFORM pg_temp.assert_true((SELECT body='{"action":"validate-provider"}'::jsonb AND timeout_ms=15000
   AND position(repeat('d',64) IN headers::text)=0 AND position(repeat('b',24) IN headers::text)=0 FROM net.test_requests WHERE id=request_id),'preflight queues no reusable credentials');
 SELECT substring(headers->>'Authorization' FROM 8) INTO token FROM net.test_requests WHERE id=request_id;
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.assert_true(NOT public.authorize_push_dispatch(token,'dispatch'),'preflight HTTP token is bound to its action');
 PERFORM pg_temp.assert_true(public.authorize_push_dispatch(token,'validate-provider'),'preflight HTTP token authorizes exactly its purpose');
 RESET ROLE;
 PERFORM pg_temp.assert_true((SELECT count(*) FROM dorm_private.notification_outbox)=before_outbox,'credential preflight does not create or claim business work');
 PERFORM pg_temp.expect_error('select dorm_private.dispatch_push_notifications(''https://attacker.example'')','Invalid Supabase project reference');
 PERFORM pg_temp.expect_error('select dorm_private.validate_push_provider(''https://attacker.example'')','Invalid Supabase project reference');

 SET LOCAL ROLE authenticated;
 PERFORM pg_temp.expect_error('select dorm_private.dispatch_push_notifications(''abcdefghijklmnopqrst'')','permission denied');
 PERFORM pg_temp.expect_error('select dorm_private.validate_push_provider(''abcdefghijklmnopqrst'')','permission denied');
 PERFORM pg_temp.expect_error('select dorm_private.create_push_dispatch_token(''dispatch'')','permission denied');
 PERFORM pg_temp.expect_error('select public.authorize_push_dispatch(''guess'',''dispatch'')','permission denied');
 PERFORM pg_temp.expect_error('select public.get_push_provider_credentials()','permission denied');
 SET LOCAL ROLE anon;
 PERFORM pg_temp.expect_error('select public.authorize_push_dispatch(''guess'',''dispatch'')','permission denied');
 PERFORM pg_temp.expect_error('select public.get_push_provider_credentials()','permission denied');
 SET LOCAL ROLE service_role;
 PERFORM pg_temp.expect_error('select dorm_private.dispatch_push_notifications(''abcdefghijklmnopqrst'')','permission denied');
 PERFORM pg_temp.expect_error('select dorm_private.validate_push_provider(''abcdefghijklmnopqrst'')','permission denied');
 PERFORM pg_temp.expect_error('select dorm_private.create_push_dispatch_token(''dispatch'')','permission denied');
 RESET ROLE;
END $$;
\echo 'Push scheduler one-use HMAC and provider preflight checks passed.'

\ir ../docs/migrations/20261030_push_delivery.rollback.sql
DO $$ BEGIN
 PERFORM pg_temp.assert_true(NOT has_function_privilege('service_role','public.authorize_push_dispatch(text,text)','EXECUTE'),'rollback disables new token authorization');
 PERFORM pg_temp.assert_true(NOT has_function_privilege('service_role','public.get_push_provider_credentials()','EXECUTE'),'rollback disables credential retrieval');
 PERFORM pg_temp.assert_true(NOT has_function_privilege('authenticated','public.register_push_installation(uuid,uuid,uuid,text,text)','EXECUTE'),'rollback disables new device bindings');
 PERFORM pg_temp.assert_true(has_function_privilege('authenticated','public.unregister_push_installation(uuid)','EXECUTE'),'rollback preserves safe logout');
 PERFORM pg_temp.assert_true((SELECT NOT enabled FROM dorm_private.push_delivery_config WHERE singleton),'rollback leaves delivery disabled');
END $$;
\echo 'Push rollback remains compatible with one-use dispatch authorization.'
