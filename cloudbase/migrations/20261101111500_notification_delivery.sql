-- Incremental CloudBase delivery migration. No keys, sends, timers or historical replay.
-- Reuses the reviewed lease/CID state machine from 20261030_push_delivery.sql,
-- with CloudBase member_sessions identity checks and a test-device allowlist.
CREATE OR REPLACE FUNCTION dorm_private.prepare_notification_delivery() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (SELECT enabled AND mode IN ('test','production') FROM dorm_private.push_delivery_config WHERE singleton) THEN NEW.status:='pending'; END IF;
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
  IF p_enabled AND NOT EXISTS(SELECT 1 FROM dorm_private.push_delivery_config WHERE singleton AND
    (mode='production' OR (mode='test' AND cardinality(test_registration_ids)>0))) THEN
    RAISE EXCEPTION 'Delivery mode or test devices missing' USING ERRCODE='22023';
  END IF;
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
       AND NOT EXISTS(SELECT 1 FROM public.poll_votes v WHERE v.poll_id=p.id AND v.member_id=n.member_id)
     WHEN 'POLL_APPROVED' THEN p.status='APPROVED' AND t.status='PENDING_CLEAN'
       AND (n.title<>'轮到你打扫了' OR n.member_id=p.target_member_id)
       AND NOT EXISTS(SELECT 1 FROM public.cleaning_logs l WHERE l.poll_id=p.id)
     ELSE true END);
$$;
CREATE OR REPLACE FUNCTION public.claim_push_notifications(p_limit integer DEFAULT 16) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE job record; device dorm_private.push_installations; lease uuid; batch jsonb:='[]'::jsonb;
BEGIN
  IF NOT coalesce((SELECT enabled AND mode IN ('test','production') FROM dorm_private.push_delivery_config WHERE singleton),false) THEN RETURN batch; END IF;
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
      AND EXISTS(SELECT 1 FROM dorm_private.push_delivery_config c JOIN dorm_private.push_installations i ON i.member_id=n.member_id AND i.active
        WHERE c.singleton AND (c.mode='production' OR i.registration_id=ANY(c.test_registration_ids)))
      AND dorm_private.push_message_is_current(o.notification_id)
      AND EXISTS(SELECT 1 FROM dorm_private.push_installations i JOIN dorm_private.member_sessions s ON s.member_id=i.member_id
        WHERE i.member_id=n.member_id AND i.dorm_id=n.dorm_id AND i.active AND i.auth_subject=s.auth_subject AND s.environment='susu-example-project')
    ORDER BY o.created_at,o.notification_id LIMIT greatest(1,least(coalesce(p_limit,16),50)) FOR UPDATE OF o SKIP LOCKED LOOP
    IF NOT dorm_private.push_message_is_current(job.notification_id) THEN
      UPDATE dorm_private.notification_outbox SET status='expired',last_error_code='STALE_MESSAGE',claim_token=NULL,lease_until=NULL WHERE notification_id=job.notification_id;
      CONTINUE;
    END IF;
    SELECT i.* INTO device FROM dorm_private.push_installations i JOIN dorm_private.member_sessions s ON s.member_id=i.member_id
      WHERE i.member_id=job.member_id AND i.dorm_id=job.dorm_id AND i.active AND i.auth_subject=s.auth_subject AND s.environment='susu-example-project';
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
   AND EXISTS(SELECT 1 FROM dorm_private.push_delivery_config c JOIN dorm_private.push_installations i ON i.id=job.installation_id
     WHERE c.singleton AND (c.mode='production' OR (c.mode='test' AND i.registration_id=ANY(c.test_registration_ids))))
   AND EXISTS(SELECT 1 FROM dorm_private.push_installations i JOIN dorm_private.member_sessions s ON s.member_id=i.member_id
     JOIN public.member_notifications n ON n.member_id=s.member_id AND n.dorm_id=i.dorm_id
     WHERE n.id=p_notification_id AND i.id=job.installation_id AND i.active AND i.binding_epoch=job.binding_epoch AND i.auth_subject=s.auth_subject AND s.environment='susu-example-project');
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
   delay_seconds:=(ARRAY[60,300,600,900,1800,3600])[job.attempts];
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


-- No provider credentials are returned by a database RPC. Inject them server-side only.
CREATE FUNCTION public.get_notification_delivery_state() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('enabled',enabled,'mode',mode,'testRegistrationIds',test_registration_ids)
    FROM dorm_private.push_delivery_config WHERE singleton;
$$;
ALTER TABLE dorm_private.push_delivery_config ADD COLUMN maintenance_next_cleanup_at timestamptz;
CREATE INDEX IF NOT EXISTS polls_due_notification ON public.polls(expires_at,dorm_id) WHERE status='ACTIVE';
CREATE FUNCTION public.maintain_notifications() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expired_dorms integer; cleaned boolean:=false;
BEGIN
  -- A duplicate timer is a no-op; acquire this before config/dorm locks.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('susu:notification-maintenance',0)) THEN
    RETURN jsonb_build_object('busy',true);
  END IF;
  expired_dorms:=dorm_private.expire_due_notification_polls();
  UPDATE dorm_private.push_delivery_config SET maintenance_next_cleanup_at=now()+interval '1 day'
    WHERE singleton AND (maintenance_next_cleanup_at IS NULL OR maintenance_next_cleanup_at<=now());
  IF FOUND THEN PERFORM dorm_private.cleanup_observability(); cleaned:=true; END IF;
  RETURN jsonb_build_object('expiredDorms',expired_dorms,'cleaned',cleaned);
END $$;
REVOKE ALL ON FUNCTION dorm_private.prepare_notification_delivery(),dorm_private.push_message_is_current(uuid),
  public.set_push_delivery_enabled(boolean),public.claim_push_notifications(integer),public.validate_push_claim(uuid,uuid),
  public.persist_push_request(uuid,uuid,jsonb),public.finish_push_notification(uuid,uuid,text,text,text),
  public.get_notification_delivery_state(),public.maintain_notifications() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.set_push_delivery_enabled(boolean),public.claim_push_notifications(integer),
  public.validate_push_claim(uuid,uuid),public.persist_push_request(uuid,uuid,jsonb),public.finish_push_notification(uuid,uuid,text,text,text),
  public.get_notification_delivery_state(),public.maintain_notifications() TO service_role;
NOTIFY pgrst, 'reload schema';
