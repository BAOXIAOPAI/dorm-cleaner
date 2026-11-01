-- Freeze the member at diagnostic submission; a stable installation subject may PIN-switch later.
-- Existing rows retain NULL because their historical member cannot be safely inferred.
ALTER TABLE dorm_private.diagnostic_reports ADD COLUMN member_id uuid REFERENCES public.members(id) ON DELETE SET NULL;
ALTER TABLE dorm_private.diagnostic_reports DROP CONSTRAINT diagnostic_reports_auth_subject_payload_sha256_key;
ALTER TABLE dorm_private.diagnostic_reports ADD UNIQUE(auth_subject,member_id,payload_sha256);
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
 SELECT id INTO report_id FROM dorm_private.diagnostic_reports WHERE auth_subject=auth.uid() AND member_id=p_member_id AND payload_sha256=digest_value;
 IF FOUND THEN RETURN jsonb_build_object('reportId',report_id); END IF;
 IF (SELECT count(*) FROM dorm_private.diagnostic_reports WHERE auth_subject=auth.uid() AND created_at>now()-interval '1 hour')>=6 THEN RAISE EXCEPTION '上传过于频繁，请一小时后重试' USING ERRCODE='54000'; END IF;
 INSERT INTO dorm_private.diagnostic_reports(auth_subject,member_id,payload,payload_sha256) VALUES(auth.uid(),p_member_id,p_report,digest_value) RETURNING id INTO report_id;
 RETURN jsonb_build_object('reportId',report_id);
END $$;
NOTIFY pgrst, 'reload schema';
