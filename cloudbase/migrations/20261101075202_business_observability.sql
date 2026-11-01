-- Device registration and safe diagnostic upload only. Sending remains disabled.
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
  auth_subject text NOT NULL,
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
  auth_subject text NOT NULL,
  payload jsonb NOT NULL, payload_sha256 bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(auth_subject,payload_sha256)
);
CREATE INDEX IF NOT EXISTS diagnostic_reports_user_time ON dorm_private.diagnostic_reports(auth_subject,created_at DESC);

CREATE OR REPLACE FUNCTION public.register_push_installation(
  p_dorm_id uuid,p_member_id uuid,p_installation_id uuid,p_registration_id text,p_app_version text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE member_row public.members; prior dorm_private.push_installations; current_epoch bigint;
BEGIN
  PERFORM dorm_private.lock_identity();
  IF p_installation_id IS NULL OR p_registration_id IS NULL OR length(p_registration_id) NOT BETWEEN 8 AND 256 OR p_registration_id !~ '^[A-Za-z0-9_-]+$'
    OR p_app_version IS NULL OR p_app_version !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' THEN
    RAISE EXCEPTION '无效的设备注册参数' USING ERRCODE='22023';
  END IF;
  -- Match the business RPC lock order: dorm, member, then device. Serializes PIN rebinding.
  PERFORM 1 FROM public.dorm_groups WHERE id=p_dorm_id FOR UPDATE;
  SELECT * INTO member_row FROM public.members WHERE id=p_member_id AND dorm_id=p_dorm_id AND id=dorm_private.current_member_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '当前身份无权注册此设备' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('susu-push-register',0));
  SELECT * INTO prior FROM dorm_private.push_installations WHERE id=p_installation_id FOR UPDATE;
  IF FOUND AND prior.auth_subject<>dorm_private.require_subject() THEN
    RAISE EXCEPTION 'Device belongs to another identity' USING ERRCODE='42501';
  END IF;
  IF NOT FOUND AND (SELECT count(*) FROM dorm_private.push_installations WHERE member_id=p_member_id AND created_at>now()-interval '30 days') >= 20 THEN
    RAISE EXCEPTION '设备注册过于频繁，请稍后重试' USING ERRCODE='54000';
  END IF;
  -- A random installation id plus the SDK registration id identifies this app install;
  -- neither is public-readable. Unbind all competing routes before activating the new one.
  UPDATE dorm_private.push_installations SET active=false,binding_epoch=binding_epoch+1,updated_at=now()
    WHERE active AND id<>p_installation_id AND (member_id=p_member_id OR registration_id=p_registration_id);
  INSERT INTO dorm_private.push_installations(id,dorm_id,member_id,auth_subject,registration_id,app_version)
    VALUES(p_installation_id,p_dorm_id,p_member_id,auth.uid(),p_registration_id,p_app_version)
    ON CONFLICT(id) DO UPDATE SET dorm_id=EXCLUDED.dorm_id,member_id=EXCLUDED.member_id,
      auth_subject=EXCLUDED.auth_subject,registration_id=EXCLUDED.registration_id,app_version=EXCLUDED.app_version,active=true,
      binding_epoch=dorm_private.push_installations.binding_epoch + CASE WHEN
        dorm_private.push_installations.active AND dorm_private.push_installations.member_id=EXCLUDED.member_id
        AND dorm_private.push_installations.auth_subject=EXCLUDED.auth_subject
        AND dorm_private.push_installations.registration_id=EXCLUDED.registration_id THEN 0 ELSE 1 END,
      updated_at=now() RETURNING binding_epoch INTO current_epoch;
  RETURN jsonb_build_object('installationId',p_installation_id,'bindingEpoch',current_epoch);
END $$;
CREATE OR REPLACE FUNCTION public.unregister_push_installation(p_installation_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM dorm_private.lock_identity();
  UPDATE dorm_private.push_installations i SET active=false,binding_epoch=binding_epoch+1,updated_at=now()
    WHERE i.id=p_installation_id AND i.auth_subject=auth.uid() AND i.active
      AND EXISTS(SELECT 1 FROM public.members m WHERE m.id=i.member_id AND m.id=dorm_private.current_member_id());
END $$;
CREATE OR REPLACE FUNCTION public.submit_diagnostic_report(p_report jsonb,p_member_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE entry jsonb; frame jsonb; report_id uuid; digest_value bytea; stamp timestamptz;
 categories text[]:=ARRAY['startup','auth','sync','task','poll','notification','update','storage','runtime','export','upload'];
 codes text[]:=ARRAY['UNKNOWN','NETWORK','TIMEOUT','PERMISSION','AUTH_REQUIRED','RATE_LIMITED','INVALID_RESPONSE','STORAGE','TYPE_ERROR','REFERENCE_ERROR','RANGE_ERROR','SYNTAX_ERROR','ABORTED','P0001','42501','23505','23503','40001','40P01','PGRST202','PGRST205','PGRST301','HTTP400','HTTP401','HTTP403','HTTP404','HTTP408','HTTP409','HTTP429','HTTP500','HTTP502','HTTP503','HTTP504'];
 files text[]:=ARRAY['App.tsx','index.js','index.bundle','index.android.bundle','DormContext.tsx','sessionLifecycle.ts','supabaseDataProvider.ts','supabaseClient.ts','cloudbaseHttpCore.ts','cloudbaseDataProvider.ts','cloudbaseClient.ts','cloudbaseSync.ts','mockDataProviderCore.ts','notification.ts','appUpdates.ts','diagnostics.ts','diagnosticsCore.ts','DiagnosticsControl.tsx','HeaderBar.tsx','HomeScreen.tsx','ManageScreen.tsx','LogsScreen.tsx','JoinDormScreen.tsx','PollModal.tsx','FeedbackProvider.tsx','push.ts','pushRuntime.ts','NotificationsControl.tsx','NotificationCenter.tsx','NotificationContext.tsx','messageCore.ts','pushCore.ts','notificationClient.ts'];
BEGIN
 PERFORM dorm_private.lock_identity();
 IF p_member_id IS NULL OR p_member_id IS DISTINCT FROM dorm_private.current_member_id() THEN RAISE EXCEPTION 'Stale member identity' USING ERRCODE='42501'; END IF;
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
 SELECT id INTO report_id FROM dorm_private.diagnostic_reports WHERE auth_subject=auth.uid() AND payload_sha256=digest_value;
 IF FOUND THEN RETURN jsonb_build_object('reportId',report_id); END IF;
 IF (SELECT count(*) FROM dorm_private.diagnostic_reports WHERE auth_subject=auth.uid() AND created_at>now()-interval '1 hour')>=6 THEN RAISE EXCEPTION '上传过于频繁，请一小时后重试' USING ERRCODE='54000'; END IF;
 INSERT INTO dorm_private.diagnostic_reports(auth_subject,payload,payload_sha256) VALUES(auth.uid(),p_report,digest_value) RETURNING id INTO report_id;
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


CREATE FUNCTION dorm_private.revoke_member_session_devices() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='DELETE' OR NEW.member_id IS DISTINCT FROM OLD.member_id THEN
    UPDATE dorm_private.push_installations SET active=false,binding_epoch=binding_epoch+1,updated_at=now()
      WHERE auth_subject=OLD.auth_subject AND active;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_member_devices AFTER UPDATE OR DELETE ON dorm_private.member_sessions
FOR EACH ROW EXECUTE FUNCTION dorm_private.revoke_member_session_devices();
ALTER TABLE dorm_private.push_delivery_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.push_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.push_delivery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.diagnostic_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dorm_private.push_delivery_config,dorm_private.push_installations,dorm_private.push_delivery_attempts,dorm_private.diagnostic_reports FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.register_push_installation(uuid,uuid,uuid,text,text),public.unregister_push_installation(uuid),public.submit_diagnostic_report(jsonb,uuid),dorm_private.cleanup_observability(),dorm_private.revoke_member_session_devices() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_push_installation(uuid,uuid,uuid,text,text),public.unregister_push_installation(uuid),public.submit_diagnostic_report(jsonb,uuid) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
