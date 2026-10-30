-- Apply after docs/migrations/20261030_push_delivery.sql.
-- Only the database owner/Cron may invoke this gate. No credentials are returned.
-- Creating the function does not schedule jobs or enable transport.
BEGIN;
CREATE OR REPLACE FUNCTION dorm_private.dispatch_push_notifications(p_project_ref text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE config dorm_private.push_delivery_config; dispatch_secret text; app_key text; master_secret text;
BEGIN
 IF p_project_ref IS NULL OR p_project_ref !~ '^[a-z0-9]{20}$' THEN
   RAISE EXCEPTION 'Invalid Supabase project reference' USING ERRCODE='22023';
 END IF;
 SELECT * INTO config FROM dorm_private.push_delivery_config WHERE singleton;
 IF NOT FOUND OR NOT config.enabled OR config.mode IS NULL OR config.mode NOT IN ('test','production') THEN RETURN NULL; END IF;
 IF config.mode='test' AND cardinality(config.test_registration_ids)=0 THEN RETURN NULL; END IF;
 dispatch_secret:=dorm_private.push_vault_secret('susu_push_dispatch_secret');
 app_key:=dorm_private.push_vault_secret('susu_jpush_app_key');
 master_secret:=dorm_private.push_vault_secret('susu_jpush_master_secret');
 IF dispatch_secret IS NULL OR length(dispatch_secret) NOT BETWEEN 32 AND 256
   OR app_key IS NULL OR app_key !~ '^[a-fA-F0-9]{24,64}$'
   OR master_secret IS NULL OR master_secret !~ '^[a-fA-F0-9]{24,64}$' THEN RETURN NULL; END IF;
 RETURN net.http_post(
   url:='https://'||p_project_ref||'.supabase.co/functions/v1/push-dispatch',
   headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||dispatch_secret),
   body:='{}'::jsonb, timeout_milliseconds:=120000
 );
END $$;
REVOKE ALL ON FUNCTION dorm_private.dispatch_push_notifications(text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
