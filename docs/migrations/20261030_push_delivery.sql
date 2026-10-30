-- Apply after 20261029_notification_foundation.sql. Back up the existing database first.
-- No keys or provider credentials are stored here. Delivery remains disabled until explicitly enabled.
BEGIN;
CREATE TABLE IF NOT EXISTS dorm_private.push_delivery_config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  activated_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO dorm_private.push_delivery_config(singleton) VALUES(true) ON CONFLICT DO NOTHING;
ALTER TABLE dorm_private.push_delivery_config ADD COLUMN IF NOT EXISTS mode text CHECK (mode IN ('test','production'));
ALTER TABLE dorm_private.push_delivery_config ADD COLUMN IF NOT EXISTS test_registration_ids text[] NOT NULL DEFAULT '{}' CHECK (cardinality(test_registration_ids)<=20);
CREATE TABLE IF NOT EXISTS dorm_private.push_installations (
  id uuid PRIMARY KEY,
  dorm_id uuid NOT NULL REFERENCES public.dorm_groups(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL REFERENCES auth.users(id),
  registration_id text NOT NULL CHECK (length(registration_id) BETWEEN 8 AND 256 AND registration_id ~ '^[A-Za-z0-9_-]+$'),
  app_version text NOT NULL CHECK (app_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
  binding_epoch bigint NOT NULL DEFAULT 1 CHECK (binding_epoch > 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_push_per_member ON dorm_private.push_installations(member_id) WHERE active;
CREATE UNIQUE INDEX IF NOT EXISTS one_active_push_per_registration ON dorm_private.push_installations(registration_id) WHERE active;
ALTER TABLE dorm_private.notification_outbox ADD COLUMN IF NOT EXISTS installation_id uuid REFERENCES dorm_private.push_installations(id) ON DELETE SET NULL;
ALTER TABLE dorm_private.notification_outbox ADD COLUMN IF NOT EXISTS binding_epoch bigint;
ALTER TABLE dorm_private.notification_outbox ADD COLUMN IF NOT EXISTS claim_token uuid;
ALTER TABLE dorm_private.notification_outbox ADD COLUMN IF NOT EXISTS last_error_code text;
ALTER TABLE dorm_private.notification_outbox ADD COLUMN IF NOT EXISTS provider_message_id text;
ALTER TABLE dorm_private.notification_outbox ADD COLUMN IF NOT EXISTS accepted_at timestamptz;
ALTER TABLE dorm_private.notification_outbox ADD COLUMN IF NOT EXISTS provider_request jsonb;
ALTER TABLE dorm_private.notification_outbox ADD COLUMN IF NOT EXISTS provider_request_created_at timestamptz;
CREATE INDEX IF NOT EXISTS push_outbox_due ON dorm_private.notification_outbox(status,next_attempt_at,created_at);
CREATE TABLE IF NOT EXISTS dorm_private.push_delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES public.member_notifications(id) ON DELETE CASCADE,
  attempt integer NOT NULL,
  result text NOT NULL CHECK (result IN ('accepted','retry','rejected','expired','held','stale')),
  provider_message_id text, error_code text,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(notification_id,attempt)
);
CREATE TABLE IF NOT EXISTS dorm_private.diagnostic_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id uuid NOT NULL REFERENCES auth.users(id),
  payload jsonb NOT NULL, payload_sha256 bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(auth_user_id,payload_sha256)
);
CREATE INDEX IF NOT EXISTS diagnostic_reports_user_time ON dorm_private.diagnostic_reports(auth_user_id,created_at DESC);

CREATE OR REPLACE FUNCTION public.register_push_installation(
  p_dorm_id uuid,p_member_id uuid,p_installation_id uuid,p_registration_id text,p_app_version text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE member_row public.members; prior dorm_private.push_installations; current_epoch bigint;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '请先登录' USING ERRCODE='42501'; END IF;
  IF p_installation_id IS NULL OR p_registration_id IS NULL OR length(p_registration_id) NOT BETWEEN 8 AND 256 OR p_registration_id !~ '^[A-Za-z0-9_-]+$'
    OR p_app_version IS NULL OR p_app_version !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' THEN
    RAISE EXCEPTION '无效的设备注册参数' USING ERRCODE='22023';
  END IF;
  -- Match the business RPC lock order: dorm, member, then device. Serializes PIN rebinding.
  PERFORM 1 FROM public.dorm_groups WHERE id=p_dorm_id FOR UPDATE;
  SELECT * INTO member_row FROM public.members WHERE id=p_member_id AND dorm_id=p_dorm_id AND auth_user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '当前身份无权注册此设备' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('susu-push-register',0));
  SELECT * INTO prior FROM dorm_private.push_installations WHERE id=p_installation_id FOR UPDATE;
  IF NOT FOUND AND (SELECT count(*) FROM dorm_private.push_installations WHERE member_id=p_member_id AND created_at>now()-interval '30 days') >= 20 THEN
    RAISE EXCEPTION '设备注册过于频繁，请稍后重试' USING ERRCODE='54000';
  END IF;
  -- A random installation id plus the SDK registration id identifies this app install;
  -- neither is public-readable. Unbind all competing routes before activating the new one.
  UPDATE dorm_private.push_installations SET active=false,binding_epoch=binding_epoch+1,updated_at=now()
    WHERE active AND id<>p_installation_id AND (member_id=p_member_id OR registration_id=p_registration_id);
  INSERT INTO dorm_private.push_installations(id,dorm_id,member_id,auth_user_id,registration_id,app_version)
    VALUES(p_installation_id,p_dorm_id,p_member_id,auth.uid(),p_registration_id,p_app_version)
    ON CONFLICT(id) DO UPDATE SET dorm_id=EXCLUDED.dorm_id,member_id=EXCLUDED.member_id,
      auth_user_id=EXCLUDED.auth_user_id,registration_id=EXCLUDED.registration_id,app_version=EXCLUDED.app_version,active=true,
      binding_epoch=dorm_private.push_installations.binding_epoch + CASE WHEN
        dorm_private.push_installations.active AND dorm_private.push_installations.member_id=EXCLUDED.member_id
        AND dorm_private.push_installations.auth_user_id=EXCLUDED.auth_user_id
        AND dorm_private.push_installations.registration_id=EXCLUDED.registration_id THEN 0 ELSE 1 END,
      updated_at=now() RETURNING binding_epoch INTO current_epoch;
  RETURN jsonb_build_object('installationId',p_installation_id,'bindingEpoch',current_epoch);
END $$;
CREATE OR REPLACE FUNCTION public.unregister_push_installation(p_installation_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '请先登录' USING ERRCODE='42501'; END IF;
  UPDATE dorm_private.push_installations i SET active=false,binding_epoch=binding_epoch+1,updated_at=now()
    WHERE i.id=p_installation_id AND i.auth_user_id=auth.uid() AND i.active
      AND EXISTS(SELECT 1 FROM public.members m WHERE m.id=i.member_id AND m.auth_user_id=auth.uid());
END $$;
CREATE OR REPLACE FUNCTION dorm_private.revoke_rebound_push_installations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
    UPDATE dorm_private.push_installations SET active=false,binding_epoch=binding_epoch+1,updated_at=now()
      WHERE member_id=NEW.id AND active;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS revoke_rebound_push ON public.members;
CREATE TRIGGER revoke_rebound_push AFTER UPDATE OF auth_user_id ON public.members FOR EACH ROW EXECUTE FUNCTION dorm_private.revoke_rebound_push_installations();
CREATE OR REPLACE FUNCTION dorm_private.prepare_notification_delivery() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (SELECT enabled FROM dorm_private.push_delivery_config WHERE singleton) THEN NEW.status:='pending'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS prepare_notification_delivery ON dorm_private.notification_outbox;
CREATE TRIGGER prepare_notification_delivery BEFORE INSERT ON dorm_private.notification_outbox
  FOR EACH ROW EXECUTE FUNCTION dorm_private.prepare_notification_delivery();
CREATE OR REPLACE FUNCTION public.set_push_delivery_enabled(p_enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous boolean; activation timestamptz;
BEGIN
  IF p_enabled IS NULL THEN RAISE EXCEPTION 'enabled is required' USING ERRCODE='22023'; END IF;
  SELECT enabled INTO previous FROM dorm_private.push_delivery_config WHERE singleton FOR UPDATE;
  IF previous IS DISTINCT FROM p_enabled THEN
    UPDATE dorm_private.push_delivery_config SET enabled=p_enabled,
      activated_at=CASE WHEN p_enabled THEN now() ELSE activated_at END,updated_at=now() WHERE singleton;
    -- Never release the historical held backlog when first enabling a provider.
    IF p_enabled THEN
      UPDATE dorm_private.notification_outbox SET status='expired',last_error_code='BEFORE_ACTIVATION'
        WHERE status='held';
    ELSE
      UPDATE dorm_private.notification_outbox SET status='held',claim_token=NULL,lease_until=NULL,last_error_code='DELIVERY_DISABLED'
        WHERE status IN ('pending','sending');
    END IF;
  END IF;
  SELECT activated_at INTO activation FROM dorm_private.push_delivery_config WHERE singleton;
  RETURN jsonb_build_object('enabled',p_enabled,'activatedAt',activation);
END $$;
CREATE OR REPLACE FUNCTION dorm_private.push_message_is_current(p_notification_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.member_notifications n JOIN public.polls p ON p.id=n.poll_id JOIN public.tasks t ON t.id=n.task_id
   WHERE n.id=p_notification_id AND n.read_at IS NULL AND CASE n.kind
     WHEN 'POLL_STARTED' THEN p.status='ACTIVE' AND p.expires_at>now()
     WHEN 'POLL_APPROVED' THEN p.status='APPROVED' AND t.status='PENDING_CLEAN'
       AND NOT EXISTS(SELECT 1 FROM public.cleaning_logs l WHERE l.poll_id=p.id)
     ELSE true END);
$$;
-- Vault is optional at migration time (plain PostgreSQL CI has no Vault extension).
-- Only these three named secrets are readable; no credentials are embedded in source or migrations.
CREATE OR REPLACE FUNCTION dorm_private.push_vault_secret(p_name text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE value text;
BEGIN
 IF p_name<>ALL(ARRAY['susu_push_dispatch_secret','susu_jpush_app_key','susu_jpush_master_secret']) OR to_regclass('vault.decrypted_secrets') IS NULL THEN RETURN NULL; END IF;
 EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name=$1 ORDER BY created_at DESC,id DESC LIMIT 1' INTO value USING p_name;
 RETURN value;
END $$;
CREATE OR REPLACE FUNCTION public.authorize_push_dispatch(p_dispatch_secret text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expected text;
BEGIN
 IF p_dispatch_secret IS NULL OR length(p_dispatch_secret) NOT BETWEEN 32 AND 256 THEN RETURN false; END IF;
 expected:=dorm_private.push_vault_secret('susu_push_dispatch_secret');
 IF expected IS NULL OR length(expected)<32 THEN RETURN false; END IF;
 RETURN extensions.digest(p_dispatch_secret,'sha256')=extensions.digest(expected,'sha256');
END $$;
CREATE OR REPLACE FUNCTION public.get_push_dispatch_configuration() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE config dorm_private.push_delivery_config; app_key text; master_secret text;
BEGIN
 SELECT * INTO config FROM dorm_private.push_delivery_config WHERE singleton;
 app_key:=dorm_private.push_vault_secret('susu_jpush_app_key');master_secret:=dorm_private.push_vault_secret('susu_jpush_master_secret');
 IF app_key IS NULL OR master_secret IS NULL OR config.mode IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('mode',config.mode,'appKey',app_key,'masterSecret',master_secret,'testRegistrationIds',to_jsonb(config.test_registration_ids));
END $$;
CREATE OR REPLACE FUNCTION public.claim_push_notifications(p_limit integer DEFAULT 16) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job record; device dorm_private.push_installations; lease uuid; batch jsonb:='[]'::jsonb;
BEGIN
  IF NOT (SELECT enabled FROM dorm_private.push_delivery_config WHERE singleton) THEN RETURN batch; END IF;
  UPDATE dorm_private.notification_outbox SET status='expired',claim_token=NULL,lease_until=NULL,last_error_code='EXPIRED'
    WHERE status IN ('pending','sending') AND expires_at<=now();
  UPDATE dorm_private.notification_outbox SET status='failed',claim_token=NULL,lease_until=NULL,last_error_code='MAX_ATTEMPTS'
    WHERE status IN ('pending','sending') AND attempts>=6 AND (lease_until IS NULL OR lease_until<=now());
  -- Retire obsolete rounds and read messages before LIMIT, so they cannot consume
  -- every slot of a small batch and postpone the current actionable notification.
  UPDATE dorm_private.notification_outbox SET status='expired',claim_token=NULL,lease_until=NULL,last_error_code='STALE_MESSAGE'
    WHERE status IN ('pending','sending') AND NOT dorm_private.push_message_is_current(notification_id);
  FOR job IN SELECT o.*,n.member_id,n.dorm_id,n.kind,n.task_id,n.poll_id,n.title
    FROM dorm_private.notification_outbox o JOIN public.member_notifications n ON n.id=o.notification_id
    WHERE ((o.status='pending' AND (o.next_attempt_at IS NULL OR o.next_attempt_at<=now())) OR (o.status='sending' AND o.lease_until<=now()))
      AND o.expires_at>now() AND o.attempts<6
      AND dorm_private.push_message_is_current(o.notification_id)
      AND EXISTS(SELECT 1 FROM dorm_private.push_installations i JOIN public.members m ON m.id=i.member_id
        WHERE i.member_id=n.member_id AND i.dorm_id=n.dorm_id AND i.active AND i.auth_user_id=m.auth_user_id)
    ORDER BY o.created_at,o.notification_id LIMIT greatest(1,least(coalesce(p_limit,16),50)) FOR UPDATE OF o SKIP LOCKED LOOP
    IF NOT dorm_private.push_message_is_current(job.notification_id) THEN
      UPDATE dorm_private.notification_outbox SET status='expired',last_error_code='STALE_MESSAGE',claim_token=NULL,lease_until=NULL WHERE notification_id=job.notification_id;
      CONTINUE;
    END IF;
    SELECT i.* INTO device FROM dorm_private.push_installations i JOIN public.members m ON m.id=i.member_id
      WHERE i.member_id=job.member_id AND i.dorm_id=job.dorm_id AND i.active AND i.auth_user_id=m.auth_user_id;
    IF NOT FOUND THEN CONTINUE; END IF;
    -- A persisted CID may already have been accepted by JPush even when its HTTP reply
    -- was lost. Never reuse that request with a new device or authentication binding.
    IF job.provider_request IS NOT NULL AND (
      job.installation_id IS DISTINCT FROM device.id OR job.binding_epoch IS DISTINCT FROM device.binding_epoch
      OR job.provider_request_created_at IS NULL OR job.provider_request_created_at<=now()-interval '24 hours') THEN
      UPDATE dorm_private.notification_outbox SET status='expired',last_error_code='REQUEST_BINDING_CHANGED',claim_token=NULL,lease_until=NULL WHERE notification_id=job.notification_id;
      CONTINUE;
    END IF;
    lease:=gen_random_uuid();
    UPDATE dorm_private.notification_outbox SET status='sending',attempts=attempts+1,lease_until=now()+interval '120 seconds',claim_token=lease,
      installation_id=device.id,binding_epoch=device.binding_epoch,next_attempt_at=NULL WHERE notification_id=job.notification_id;
    batch:=batch || jsonb_build_array(jsonb_build_object('notificationId',job.notification_id,'claimToken',lease,
      'registrationId',device.registration_id,'bindingEpoch',device.binding_epoch,'installationId',device.id,
      'dormId',job.dorm_id,'taskId',job.task_id,'pollId',job.poll_id,'kind',job.kind,'title',job.title,'expiresAt',job.expires_at,
      'providerRequest',job.provider_request));
  END LOOP;
  RETURN batch;
END $$;
CREATE OR REPLACE FUNCTION public.validate_push_claim(p_notification_id uuid,p_claim_token uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job dorm_private.notification_outbox; valid boolean;
BEGIN
 SELECT * INTO job FROM dorm_private.notification_outbox WHERE notification_id=p_notification_id FOR UPDATE;
 IF NOT FOUND OR job.status<>'sending' OR job.claim_token IS DISTINCT FROM p_claim_token OR job.lease_until<=now() THEN RETURN false; END IF;
 valid:=(SELECT enabled FROM dorm_private.push_delivery_config WHERE singleton)
   AND job.expires_at>now() AND dorm_private.push_message_is_current(p_notification_id)
   AND EXISTS(SELECT 1 FROM dorm_private.push_installations i JOIN public.members m ON m.id=i.member_id
     JOIN public.member_notifications n ON n.member_id=m.id AND n.dorm_id=m.dorm_id
     WHERE n.id=p_notification_id AND i.id=job.installation_id AND i.active AND i.binding_epoch=job.binding_epoch AND i.auth_user_id=m.auth_user_id);
 IF NOT valid THEN
   UPDATE dorm_private.notification_outbox SET status='expired',claim_token=NULL,lease_until=NULL,last_error_code='CLAIM_NO_LONGER_VALID' WHERE notification_id=p_notification_id;
 END IF;
 RETURN valid;
END $$;
-- Persist the real, provider-issued CID and exact request BEFORE the first network send.
-- A lost send response or failed acknowledgement can then safely retry the same CID.
CREATE OR REPLACE FUNCTION public.persist_push_request(p_notification_id uuid,p_claim_token uuid,p_request jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job dorm_private.notification_outbox; notification public.member_notifications; registration text;
BEGIN
 SELECT * INTO job FROM dorm_private.notification_outbox WHERE notification_id=p_notification_id FOR UPDATE;
 IF NOT FOUND OR NOT public.validate_push_claim(p_notification_id,p_claim_token) THEN RETURN NULL; END IF;
 IF job.provider_request IS NOT NULL THEN RETURN job.provider_request; END IF;
 SELECT * INTO notification FROM public.member_notifications WHERE id=p_notification_id;
 SELECT registration_id INTO registration FROM dorm_private.push_installations WHERE id=job.installation_id;
 IF p_request IS NULL OR jsonb_typeof(p_request)<>'object' OR octet_length(p_request::text)>8192
   OR coalesce(p_request->>'cid','') !~ '^[a-fA-F0-9]{24}-[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$'
   OR p_request->'audience' IS DISTINCT FROM jsonb_build_object('registration_id',jsonb_build_array(registration))
   OR p_request#>>'{notification,android,extras,notification_id}' IS DISTINCT FROM p_notification_id::text
   OR p_request#>>'{notification,android,extras,dorm_id}' IS DISTINCT FROM notification.dorm_id::text
   OR p_request#>>'{notification,android,extras,task_id}' IS DISTINCT FROM notification.task_id::text
   OR p_request#>>'{notification,android,extras,poll_id}' IS DISTINCT FROM notification.poll_id::text THEN
   RAISE EXCEPTION 'Invalid provider request' USING ERRCODE='22023';
 END IF;
 UPDATE dorm_private.notification_outbox SET provider_request=p_request,provider_request_created_at=now() WHERE notification_id=p_notification_id;
 RETURN p_request;
END $$;
CREATE OR REPLACE FUNCTION public.finish_push_notification(
 p_notification_id uuid,p_claim_token uuid,p_result text,p_provider_message_id text DEFAULT NULL,p_error_code text DEFAULT NULL
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job dorm_private.notification_outbox; outcome text; delay_seconds integer;
BEGIN
 IF p_result NOT IN ('accepted','retry','invalid_token','rejected','held') OR p_result IS NULL
   OR (p_provider_message_id IS NOT NULL AND p_provider_message_id !~ '^[0-9]{1,40}$')
   OR (p_error_code IS NOT NULL AND p_error_code !~ '^[A-Z0-9_]{1,64}$') THEN RAISE EXCEPTION 'Invalid delivery outcome' USING ERRCODE='22023'; END IF;
 SELECT * INTO job FROM dorm_private.notification_outbox WHERE notification_id=p_notification_id FOR UPDATE;
 IF NOT FOUND OR job.status<>'sending' OR job.claim_token IS DISTINCT FROM p_claim_token OR job.lease_until<=now() THEN RETURN false; END IF;
 IF NOT public.validate_push_claim(p_notification_id,p_claim_token) THEN RETURN false; END IF;
 outcome:=CASE p_result WHEN 'invalid_token' THEN 'rejected' ELSE p_result END;
 INSERT INTO dorm_private.push_delivery_attempts(notification_id,attempt,result,provider_message_id,error_code)
   VALUES(p_notification_id,job.attempts,outcome,p_provider_message_id,p_error_code) ON CONFLICT DO NOTHING;
 IF p_result='accepted' THEN
   UPDATE dorm_private.notification_outbox SET status='sent',accepted_at=now(),provider_message_id=p_provider_message_id,last_error_code=NULL,claim_token=NULL,lease_until=NULL WHERE notification_id=p_notification_id;
 ELSIF p_result='held' THEN
   UPDATE dorm_private.notification_outbox SET status='held',last_error_code=p_error_code,claim_token=NULL,lease_until=NULL WHERE notification_id=p_notification_id;
 ELSIF p_result='retry' AND job.attempts<6 AND job.expires_at>now() THEN
   delay_seconds:=(ARRAY[60,300,900,1800,3600,3600])[job.attempts];
   UPDATE dorm_private.notification_outbox SET status='pending',next_attempt_at=now()+make_interval(secs=>delay_seconds),last_error_code=p_error_code,claim_token=NULL,lease_until=NULL WHERE notification_id=p_notification_id;
 ELSE
   UPDATE dorm_private.notification_outbox SET status='failed',last_error_code=p_error_code,claim_token=NULL,lease_until=NULL WHERE notification_id=p_notification_id;
 END IF;
 IF p_result='invalid_token' THEN
   UPDATE dorm_private.push_installations SET active=false,binding_epoch=binding_epoch+1,updated_at=now()
     WHERE id=job.installation_id AND binding_epoch=job.binding_epoch;
 END IF;
 -- Provider acceptance is not delivery-to-device or a read acknowledgement. Never update read_at here.
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.submit_diagnostic_report(p_report jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE entry jsonb; frame jsonb; report_id uuid; digest_value bytea; stamp timestamptz;
 categories text[]:=ARRAY['startup','auth','sync','task','poll','notification','update','storage','runtime','export','upload'];
 codes text[]:=ARRAY['UNKNOWN','NETWORK','TIMEOUT','PERMISSION','AUTH_REQUIRED','RATE_LIMITED','INVALID_RESPONSE','STORAGE','TYPE_ERROR','REFERENCE_ERROR','RANGE_ERROR','SYNTAX_ERROR','ABORTED','P0001','42501','23505','23503','40001','40P01','PGRST202','PGRST205','PGRST301','HTTP400','HTTP401','HTTP403','HTTP404','HTTP408','HTTP409','HTTP429','HTTP500','HTTP502','HTTP503','HTTP504'];
 files text[]:=ARRAY['App.tsx','index.js','index.bundle','index.android.bundle','DormContext.tsx','sessionLifecycle.ts','supabaseDataProvider.ts','supabaseClient.ts','mockDataProviderCore.ts','notification.ts','appUpdates.ts','diagnostics.ts','diagnosticsCore.ts','DiagnosticsControl.tsx','HeaderBar.tsx','HomeScreen.tsx','ManageScreen.tsx','LogsScreen.tsx','JoinDormScreen.tsx','PollModal.tsx','FeedbackProvider.tsx','push.ts','pushRuntime.ts','NotificationsControl.tsx','NotificationCenter.tsx','NotificationContext.tsx','messageCore.ts','pushCore.ts','notificationClient.ts'];
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.members WHERE auth_user_id=auth.uid()) THEN RAISE EXCEPTION '请先进入寝室再上传日志' USING ERRCODE='42501'; END IF;
 IF p_report IS NULL OR jsonb_typeof(p_report)<>'object' OR octet_length(p_report::text)>131072
   OR NOT (p_report ?& ARRAY['schemaVersion','appVersion','buildVersion','platform','osVersion','generatedAt','entries'])
   OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_report) k WHERE k<>ALL(ARRAY['schemaVersion','appVersion','buildVersion','platform','osVersion','generatedAt','entries']))
   OR EXISTS(SELECT 1 FROM unnest(ARRAY['appVersion','platform','osVersion','generatedAt']) k WHERE jsonb_typeof(p_report->k)<>'string')
   OR p_report->'schemaVersion'<>'1'::jsonb OR p_report->>'appVersion' !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'
   OR NOT (p_report->'buildVersion'='null'::jsonb OR (jsonb_typeof(p_report->'buildVersion')='string' AND p_report->>'buildVersion' ~ '^[0-9]{1,10}$'))
   OR p_report->>'platform'<>ALL(ARRAY['android','ios','web']) OR p_report->>'osVersion' !~ '^([0-9.]{1,24}|unknown)$'
   OR p_report->>'generatedAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{3})?Z$'
   OR jsonb_typeof(p_report->'entries')<>'array' THEN RAISE EXCEPTION '日志格式无效或含不允许字段' USING ERRCODE='22023'; END IF;
 stamp:=(p_report->>'generatedAt')::timestamptz;
 IF stamp>now()+interval '5 minutes' OR stamp<now()-interval '90 days' OR jsonb_array_length(p_report->'entries') NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '日志时间或数量无效' USING ERRCODE='22023'; END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(p_report->'entries') LOOP
   IF jsonb_typeof(entry)<>'object' OR NOT (entry ?& ARRAY['id','at','level','category','code','fatal','frames','appVersion','buildVersion'])
     OR EXISTS(SELECT 1 FROM jsonb_object_keys(entry) k WHERE k<>ALL(ARRAY['id','at','level','category','code','fatal','frames','appVersion','buildVersion']))
     OR EXISTS(SELECT 1 FROM unnest(ARRAY['id','at','level','category','code','appVersion']) k WHERE jsonb_typeof(entry->k)<>'string')
     OR entry->>'id' !~ '^[a-f0-9]{16,64}$' OR entry->>'at' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{3})?Z$'
     OR entry->>'level'<>ALL(ARRAY['error','warn']) OR entry->>'category'<>ALL(categories) OR entry->>'code'<>ALL(codes)
     OR jsonb_typeof(entry->'fatal')<>'boolean' OR entry->>'appVersion' !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'
     OR NOT(entry->'buildVersion'='null'::jsonb OR (jsonb_typeof(entry->'buildVersion')='string' AND entry->>'buildVersion' ~ '^[0-9]{1,10}$'))
     OR jsonb_typeof(entry->'frames')<>'array' THEN RAISE EXCEPTION '日志条目格式无效' USING ERRCODE='22023'; END IF;
   stamp:=(entry->>'at')::timestamptz;
   IF stamp>now()+interval '5 minutes' OR stamp<now()-interval '90 days' OR jsonb_array_length(entry->'frames')>8 THEN RAISE EXCEPTION '日志时间或栈帧数量无效' USING ERRCODE='22023'; END IF;
   FOR frame IN SELECT value FROM jsonb_array_elements(entry->'frames') LOOP
     IF jsonb_typeof(frame)<>'object' OR NOT(frame ?& ARRAY['file','line','column'])
       OR EXISTS(SELECT 1 FROM jsonb_object_keys(frame) k WHERE k<>ALL(ARRAY['file','line','column']))
       OR jsonb_typeof(frame->'file')<>'string' OR frame->>'file'<>ALL(files) OR jsonb_typeof(frame->'line')<>'number' OR frame->>'line' !~ '^[0-9]{1,8}$'
       OR jsonb_typeof(frame->'column')<>'number' OR frame->>'column' !~ '^[0-9]{1,8}$'
       OR (CASE WHEN frame->>'line' ~ '^[0-9]{1,8}$' THEN (frame->>'line')::integer ELSE 0 END)<1
       OR (CASE WHEN frame->>'column' ~ '^[0-9]{1,8}$' THEN (frame->>'column')::integer ELSE 0 END)<1 THEN RAISE EXCEPTION '日志栈帧格式无效' USING ERRCODE='22023'; END IF;
   END LOOP;
 END LOOP;
 IF (SELECT count(*) FROM jsonb_array_elements(p_report->'entries'))<>(SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(p_report->'entries')) THEN RAISE EXCEPTION '日志条目重复' USING ERRCODE='22023'; END IF;
 digest_value:=extensions.digest(p_report::text,'sha256');
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,301530));
 SELECT id INTO report_id FROM dorm_private.diagnostic_reports WHERE auth_user_id=auth.uid() AND payload_sha256=digest_value;
 IF FOUND THEN RETURN jsonb_build_object('reportId',report_id); END IF;
 IF (SELECT count(*) FROM dorm_private.diagnostic_reports WHERE auth_user_id=auth.uid() AND created_at>now()-interval '1 hour')>=6 THEN RAISE EXCEPTION '上传过于频繁，请一小时后重试' USING ERRCODE='54000'; END IF;
 INSERT INTO dorm_private.diagnostic_reports(auth_user_id,payload,payload_sha256) VALUES(auth.uid(),p_report,digest_value) RETURNING id INTO report_id;
 RETURN jsonb_build_object('reportId',report_id);
END $$;
CREATE OR REPLACE FUNCTION dorm_private.cleanup_observability() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 DELETE FROM dorm_private.diagnostic_reports WHERE created_at<now()-interval '30 days';
 DELETE FROM dorm_private.push_delivery_attempts WHERE created_at<now()-interval '30 days';
 DELETE FROM dorm_private.notification_events WHERE created_at<now()-interval '90 days';
 DELETE FROM dorm_private.push_installations WHERE NOT active AND updated_at<now()-interval '30 days';
END $$;

ALTER TABLE dorm_private.push_delivery_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.push_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.push_delivery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.diagnostic_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dorm_private.push_delivery_config,dorm_private.push_installations,dorm_private.push_delivery_attempts,dorm_private.diagnostic_reports FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.register_push_installation(uuid,uuid,uuid,text,text),public.unregister_push_installation(uuid),public.submit_diagnostic_report(jsonb),
 public.set_push_delivery_enabled(boolean),public.claim_push_notifications(integer),public.validate_push_claim(uuid,uuid),public.persist_push_request(uuid,uuid,jsonb),public.finish_push_notification(uuid,uuid,text,text,text),
 dorm_private.revoke_rebound_push_installations(),dorm_private.prepare_notification_delivery(),dorm_private.push_message_is_current(uuid),dorm_private.cleanup_observability(),
 dorm_private.push_vault_secret(text),public.authorize_push_dispatch(text),public.get_push_dispatch_configuration() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_push_installation(uuid,uuid,uuid,text,text),public.unregister_push_installation(uuid),public.submit_diagnostic_report(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_push_delivery_enabled(boolean),public.claim_push_notifications(integer),public.validate_push_claim(uuid,uuid),public.persist_push_request(uuid,uuid,jsonb),public.finish_push_notification(uuid,uuid,text,text,text),public.authorize_push_dispatch(text),public.get_push_dispatch_configuration() TO service_role;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') AND NOT EXISTS(
   SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='member_notifications') THEN
   ALTER PUBLICATION supabase_realtime ADD TABLE public.member_notifications;
 END IF;
END $$;
COMMIT;
