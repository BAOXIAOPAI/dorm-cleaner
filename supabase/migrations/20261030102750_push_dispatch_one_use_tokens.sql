-- pg_net is platform-managed and its queue/response ACLs are not under this
-- project's control. Queue ONLY a short-lived signed capability, never a key.
BEGIN;
CREATE TABLE IF NOT EXISTS dorm_private.dispatch_token_uses (
  nonce uuid PRIMARY KEY,
  action text NOT NULL CHECK (action IN ('dispatch','validate-provider')),
  issued_at timestamptz NOT NULL,
  used_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS dispatch_token_uses_time ON dorm_private.dispatch_token_uses(used_at);
ALTER TABLE dorm_private.dispatch_token_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dorm_private.dispatch_token_uses FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION dorm_private.create_push_dispatch_token(p_action text DEFAULT 'dispatch') RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE secret text; payload text;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('dispatch','validate-provider') THEN
   RAISE EXCEPTION 'Invalid dispatch action' USING ERRCODE='22023';
 END IF;
 secret:=dorm_private.push_vault_secret('susu_push_dispatch_secret');
 IF secret IS NULL OR length(secret) NOT BETWEEN 32 AND 256 THEN RETURN NULL; END IF;
 payload:='v1.'||floor(extract(epoch FROM clock_timestamp()))::bigint::text||'.'||gen_random_uuid()::text;
 RETURN payload||'.'||encode(extensions.hmac(payload||':'||p_action,secret,'sha256'),'hex');
END $$;
REVOKE ALL ON FUNCTION dorm_private.create_push_dispatch_token(text) FROM PUBLIC,anon,authenticated,service_role;

-- Remove the legacy raw-secret authorizer entirely, including its old grant.
DROP FUNCTION IF EXISTS public.authorize_push_dispatch(text);
CREATE OR REPLACE FUNCTION public.authorize_push_dispatch(p_dispatch_secret text,p_action text DEFAULT 'dispatch') RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE parts text[]; secret text; expected text; issued bigint; current_second bigint; inserted_nonce uuid;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('dispatch','validate-provider') OR p_dispatch_secret IS NULL
   OR p_dispatch_secret !~ '^v1\.[0-9]{10,12}\.[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.[a-f0-9]{64}$' THEN RETURN false; END IF;
 parts:=string_to_array(p_dispatch_secret,'.');
 issued:=parts[2]::bigint;
 current_second:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 IF issued<current_second-120 OR issued>current_second+5 THEN RETURN false; END IF;
 secret:=dorm_private.push_vault_secret('susu_push_dispatch_secret');
 IF secret IS NULL OR length(secret) NOT BETWEEN 32 AND 256 THEN RETURN false; END IF;
 expected:=encode(extensions.hmac(parts[1]||'.'||parts[2]||'.'||parts[3]||':'||p_action,secret,'sha256'),'hex');
 -- Hash the supplied/expected MACs before comparing so a mismatch cannot
 -- expose a useful prefix of the original HMAC through comparison timing.
 IF extensions.digest(parts[4],'sha256')<>extensions.digest(expected,'sha256') THEN RETURN false; END IF;
 INSERT INTO dorm_private.dispatch_token_uses(nonce,action,issued_at)
   VALUES(parts[3]::uuid,p_action,to_timestamp(issued)) ON CONFLICT(nonce) DO NOTHING RETURNING nonce INTO inserted_nonce;
 RETURN inserted_nonce IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.authorize_push_dispatch(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_push_dispatch(text,text) TO service_role;

-- Provider-only preflight needs no delivery mode, allowlist, queue claim or send.
CREATE OR REPLACE FUNCTION public.get_push_provider_credentials() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE app_key text; master_secret text;
BEGIN
 app_key:=dorm_private.push_vault_secret('susu_jpush_app_key');
 master_secret:=dorm_private.push_vault_secret('susu_jpush_master_secret');
 IF app_key IS NULL OR app_key !~ '^[a-fA-F0-9]{24,64}$'
   OR master_secret IS NULL OR master_secret !~ '^[a-fA-F0-9]{24,64}$' THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('appKey',app_key,'masterSecret',master_secret);
END $$;
REVOKE ALL ON FUNCTION public.get_push_provider_credentials() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_push_provider_credentials() TO service_role;

CREATE OR REPLACE FUNCTION dorm_private.dispatch_push_notifications(p_project_ref text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE config dorm_private.push_delivery_config; token text;
BEGIN
 IF p_project_ref IS NULL OR p_project_ref !~ '^[a-z0-9]{20}$' THEN
   RAISE EXCEPTION 'Invalid Supabase project reference' USING ERRCODE='22023';
 END IF;
 SELECT * INTO config FROM dorm_private.push_delivery_config WHERE singleton;
 IF NOT FOUND OR NOT config.enabled OR config.mode IS NULL OR config.mode NOT IN ('test','production') THEN RETURN NULL; END IF;
 IF config.mode='test' AND cardinality(config.test_registration_ids)=0 THEN RETURN NULL; END IF;
 IF public.get_push_provider_credentials() IS NULL THEN RETURN NULL; END IF;
 token:=dorm_private.create_push_dispatch_token('dispatch');
 IF token IS NULL THEN RETURN NULL; END IF;
 RETURN net.http_post(
   url:='https://'||p_project_ref||'.supabase.co/functions/v1/push-dispatch',
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),
   body:='{"action":"dispatch"}'::jsonb,timeout_milliseconds:=120000
 );
END $$;
REVOKE ALL ON FUNCTION dorm_private.dispatch_push_notifications(text) FROM PUBLIC,anon,authenticated,service_role;

-- Explicit owner-only credential check, usable while delivery is disabled.
CREATE OR REPLACE FUNCTION dorm_private.validate_push_provider(p_project_ref text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE token text;
BEGIN
 IF p_project_ref IS NULL OR p_project_ref !~ '^[a-z0-9]{20}$' THEN
   RAISE EXCEPTION 'Invalid Supabase project reference' USING ERRCODE='22023';
 END IF;
 IF public.get_push_provider_credentials() IS NULL THEN RETURN NULL; END IF;
 token:=dorm_private.create_push_dispatch_token('validate-provider');
 IF token IS NULL THEN RETURN NULL; END IF;
 RETURN net.http_post(
   url:='https://'||p_project_ref||'.supabase.co/functions/v1/push-dispatch',
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),
   body:='{"action":"validate-provider"}'::jsonb,timeout_milliseconds:=15000
 );
END $$;
REVOKE ALL ON FUNCTION dorm_private.validate_push_provider(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION dorm_private.cleanup_observability() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM dorm_private.diagnostic_reports WHERE created_at<now()-interval '30 days';
 DELETE FROM dorm_private.push_delivery_attempts WHERE created_at<now()-interval '30 days';
 DELETE FROM dorm_private.notification_events WHERE created_at<now()-interval '90 days';
 DELETE FROM dorm_private.push_installations WHERE NOT active AND updated_at<now()-interval '30 days';
 -- Ten minutes exceeds token validity including allowed clock skew.
 DELETE FROM dorm_private.dispatch_token_uses WHERE used_at<clock_timestamp()-interval '10 minutes';
END $$;
REVOKE ALL ON FUNCTION dorm_private.cleanup_observability() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
