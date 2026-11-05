-- Additive: staged reminders for polls that are still open.
-- Two extra nudges maximum: halfway (12h) and final (2h before expiry).
-- Never re-notifies a member who already voted; never fires after resolution.
BEGIN;
DO $$ BEGIN
  IF current_database() NOT IN ('susu_cvm_test','susu_cvm_ci','susu_cvm_restore_test')
    OR to_regclass('cvm_auth.schema_version') IS NULL OR to_regclass('cvm_auth.migrations') IS NULL THEN
    RAISE EXCEPTION 'Requires an initialized designated CVM database';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('susu:cvm:migration',0));
END $$;
INSERT INTO cvm_auth.migrations(version) VALUES('20261105_poll_reminders');

-- Widen the event kind allowlist without touching existing rows.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid='dorm_private.notification_events'::regclass AND contype='c'
      AND pg_get_constraintdef(oid) LIKE '%POLL_STARTED%'
  LOOP
    EXECUTE format('ALTER TABLE dorm_private.notification_events DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $$;
ALTER TABLE dorm_private.notification_events ADD CONSTRAINT notification_events_kind_check
  CHECK (kind IN ('POLL_STARTED','POLL_APPROVED','POLL_REJECTED','POLL_EXPIRED','CLEANING_COMPLETED','POLL_REMINDER'));

-- A reminder is stale once the poll resolves or the recipient votes.
CREATE OR REPLACE FUNCTION dorm_private.push_message_is_current(p_notification_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.member_notifications n JOIN public.polls p ON p.id=n.poll_id JOIN public.tasks t ON t.id=n.task_id
   WHERE n.id=p_notification_id AND n.read_at IS NULL AND CASE n.kind
     WHEN 'POLL_STARTED' THEN p.status='ACTIVE' AND p.expires_at>now()
       AND NOT EXISTS(SELECT 1 FROM public.poll_votes v WHERE v.poll_id=p.id AND v.member_id=n.member_id)
     WHEN 'POLL_REMINDER' THEN p.status='ACTIVE' AND p.expires_at>now()
       AND NOT EXISTS(SELECT 1 FROM public.poll_votes v WHERE v.poll_id=p.id AND v.member_id=n.member_id)
     WHEN 'POLL_APPROVED' THEN p.status='APPROVED' AND t.status='PENDING_CLEAN'
       AND (n.title<>'轮到你打扫了' OR n.member_id=p.target_member_id)
       AND NOT EXISTS(SELECT 1 FROM public.cleaning_logs l WHERE l.poll_id=p.id)
     ELSE true END);
$$;
REVOKE ALL ON FUNCTION dorm_private.push_message_is_current(uuid) FROM PUBLIC,anon,authenticated;

-- One event row per (poll, stage) is the idempotency guard: the unique event_key
-- makes each stage fire at most once no matter how often maintenance runs.
CREATE OR REPLACE FUNCTION dorm_private.remind_pending_voters() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p record; v_member uuid; eid uuid; nid uuid; stage text; rcount integer:=0; task_title text;
BEGIN
  FOR p IN SELECT * FROM public.polls
    WHERE status='ACTIVE' AND expires_at>now()
      AND (now()>=created_at+interval '12 hours' OR now()>=expires_at-interval '2 hours')
  LOOP
    stage:=CASE WHEN now()>=p.expires_at-interval '2 hours' THEN 'final' ELSE 'half' END;
    INSERT INTO dorm_private.notification_events(event_key,dorm_id,kind,task_id,poll_id,actor_id)
      VALUES('poll:'||p.id||':remind:'||stage,p.dorm_id,'POLL_REMINDER',p.task_id,p.id,NULL)
      ON CONFLICT(event_key) DO NOTHING
      RETURNING id INTO eid;
    CONTINUE WHEN eid IS NULL;
    SELECT title INTO task_title FROM public.tasks WHERE id=p.task_id;
    FOR v_member IN
      SELECT m.id FROM public.members m
      WHERE m.dorm_id=p.dorm_id AND m.id=ANY(p.eligible_member_ids)
        AND NOT EXISTS(SELECT 1 FROM public.poll_votes v WHERE v.poll_id=p.id AND v.member_id=m.id)
    LOOP
      INSERT INTO public.member_notifications(event_id,dorm_id,member_id,kind,task_id,poll_id,title,body,alert)
        VALUES(eid,p.dorm_id,v_member,'POLL_REMINDER',p.task_id,p.id,
          '投票还没结束',
          '「'||coalesce(task_title,'本次清洁')||'」还在等你投票，'
            ||CASE WHEN stage='final' THEN '还剩不到 2 小时。' ELSE '打开苏宿投一下。' END,
          true)
        RETURNING id INTO nid;
      INSERT INTO dorm_private.notification_outbox(notification_id,expires_at)
        VALUES(nid,p.expires_at);
      rcount:=rcount+1;
    END LOOP;
  END LOOP;
  RETURN rcount;
END $$;
REVOKE ALL ON FUNCTION dorm_private.remind_pending_voters() FROM PUBLIC,anon,authenticated,service_role;

-- Keep the existing maintenance contract; reminders run before the cleanup window
-- update so that statement's FOUND semantics stay unchanged.
CREATE OR REPLACE FUNCTION public.maintain_notifications() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expired_dorms integer; cleaned boolean:=false; reminded integer:=0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('susu:notification-maintenance',0)) THEN
    RETURN jsonb_build_object('busy',true);
  END IF;
  expired_dorms:=dorm_private.expire_due_notification_polls();
  reminded:=dorm_private.remind_pending_voters();
  UPDATE dorm_private.push_delivery_config SET maintenance_next_cleanup_at=now()+interval '1 day'
    WHERE singleton AND (maintenance_next_cleanup_at IS NULL OR maintenance_next_cleanup_at<=now());
  IF FOUND THEN PERFORM dorm_private.cleanup_observability(); cleaned:=true; END IF;
  -- Only committed successful maintenance advances the private health timestamp.
  UPDATE dorm_private.push_delivery_config SET maintenance_last_run_at=now() WHERE singleton;
  RETURN jsonb_build_object('expiredDorms',expired_dorms,'cleaned',cleaned,'reminded',reminded);
END $$;
REVOKE ALL ON FUNCTION public.maintain_notifications() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maintain_notifications() TO service_role;
COMMIT;
