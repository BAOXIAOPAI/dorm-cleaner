-- Additive notification foundation. Back up the database before applying to an existing project.
-- Does not send push notifications, register devices, or backfill old events.

CREATE TABLE IF NOT EXISTS dorm_private.notification_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  dorm_id uuid NOT NULL REFERENCES public.dorm_groups(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('POLL_STARTED','POLL_APPROVED','POLL_REJECTED','POLL_EXPIRED','CLEANING_COMPLETED')),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.members(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.member_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES dorm_private.notification_events(id) ON DELETE CASCADE,
  dorm_id uuid NOT NULL REFERENCES public.dorm_groups(id) ON DELETE CASCADE,
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  kind text NOT NULL,
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  title text NOT NULL, body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
  UNIQUE(event_id, member_id)
);
CREATE INDEX IF NOT EXISTS notifications_member_time ON public.member_notifications(member_id, created_at DESC, id DESC);
ALTER TABLE public.member_notifications ADD COLUMN IF NOT EXISTS alert boolean NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS dorm_private.notification_outbox (
  notification_id uuid PRIMARY KEY REFERENCES public.member_notifications(id) ON DELETE CASCADE,
  -- Held until a provider and device lifecycle have been verified. Never silently treat these as sent.
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held','pending','sending','sent','expired','failed')),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz, lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.polls ADD COLUMN IF NOT EXISTS resolution_reason text;
ALTER TABLE public.polls ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES public.members(id);
ALTER TABLE public.cleaning_logs ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES public.members(id);

-- Capture the actor when the mutation happens, not at deferred-trigger execution time.
CREATE OR REPLACE FUNCTION dorm_private.capture_notification_actor() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'polls' THEN
    IF OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE' THEN
      NEW.resolution_reason := CASE WHEN NEW.status = 'REJECTED' AND NEW.expires_at <= now() THEN 'expired'
        WHEN NEW.status = 'APPROVED' THEN 'approved' ELSE 'rejected' END;
      IF NEW.resolution_reason = 'expired' THEN
        -- Reading details can lazily expire a poll; the reader did not decide the result.
        NEW.resolved_by := NULL;
      ELSE
        SELECT id INTO NEW.resolved_by FROM public.members WHERE dorm_id = NEW.dorm_id AND id = dorm_private.current_member_id();
      END IF;
    END IF;
  ELSE
    SELECT m.id INTO NEW.confirmed_by FROM public.members m JOIN public.tasks t ON t.dorm_id=m.dorm_id
      WHERE t.id=NEW.task_id AND m.id=dorm_private.current_member_id();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS capture_poll_actor ON public.polls;
CREATE TRIGGER capture_poll_actor BEFORE UPDATE ON public.polls FOR EACH ROW EXECUTE FUNCTION dorm_private.capture_notification_actor();
DROP TRIGGER IF EXISTS capture_completion_actor ON public.cleaning_logs;
CREATE TRIGGER capture_completion_actor BEFORE INSERT ON public.cleaning_logs FOR EACH ROW EXECUTE FUNCTION dorm_private.capture_notification_actor();

CREATE OR REPLACE FUNCTION dorm_private.record_notification_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.polls; t public.tasks; k text; event_key_value text; actor uuid;
  eid uuid; recipient public.members; nid uuid; heading text; content text; target_name text; next_name text; should_alert boolean;
BEGIN
  IF TG_TABLE_NAME = 'polls' THEN
    SELECT * INTO p FROM public.polls WHERE id=NEW.id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF TG_OP = 'INSERT' THEN
      -- A leader or a small dorm can approve within the creation transaction.
      IF p.status <> 'ACTIVE' THEN RETURN NULL; END IF;
      k := 'POLL_STARTED'; actor := p.initiator_id; event_key_value := 'poll:' || p.id || ':started';
    ELSE
      IF OLD.status <> 'ACTIVE' OR NEW.status = 'ACTIVE' THEN RETURN NULL; END IF;
      k := CASE WHEN NEW.status='APPROVED' THEN 'POLL_APPROVED' WHEN NEW.resolution_reason='expired' THEN 'POLL_EXPIRED' ELSE 'POLL_REJECTED' END;
      actor := NEW.resolved_by; event_key_value := 'poll:' || p.id || ':resolved';
    END IF;
  ELSE
    SELECT * INTO p FROM public.polls WHERE id=NEW.poll_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    k := 'CLEANING_COMPLETED'; actor := NEW.confirmed_by; event_key_value := 'cleaning:' || NEW.id || ':completed';
  END IF;
  SELECT * INTO t FROM public.tasks WHERE id=p.task_id;
  SELECT name INTO target_name FROM public.members WHERE id=p.target_member_id;
  SELECT m.name INTO next_name FROM public.task_rosters r JOIN public.members m ON m.id=r.member_id
    WHERE r.task_id=t.id AND r.order_index=t.current_roster_index;
  INSERT INTO dorm_private.notification_events(event_key,dorm_id,kind,task_id,poll_id,actor_id)
    VALUES(event_key_value,p.dorm_id,k,t.id,p.id,actor) ON CONFLICT(event_key) DO NOTHING RETURNING id INTO eid;
  IF eid IS NULL THEN RETURN NULL; END IF;
  FOR recipient IN SELECT * FROM public.members WHERE dorm_id=p.dorm_id
    AND (k='CLEANING_COMPLETED' OR id=ANY(p.eligible_member_ids)) LOOP
    heading := CASE k WHEN 'POLL_STARTED' THEN '有新的清洁投票'
      WHEN 'POLL_APPROVED' THEN CASE WHEN recipient.id=p.target_member_id THEN '轮到你打扫了' ELSE '投票已通过' END
      WHEN 'POLL_EXPIRED' THEN '投票已超时结束' WHEN 'POLL_REJECTED' THEN '本次无需打扫' ELSE '打扫已完成' END;
    content := CASE k WHEN 'POLL_STARTED' THEN '「' || t.title || '」需要打扫吗？'
      WHEN 'POLL_APPROVED' THEN '「' || t.title || '」本轮由' || target_name || '负责。'
      WHEN 'POLL_EXPIRED' THEN '「' || t.title || '」24 小时内未通过，排班不变。'
      WHEN 'POLL_REJECTED' THEN '「' || t.title || '」本轮未通过，排班不变。'
      ELSE target_name || '已完成「' || t.title || '」，下轮由' || coalesce(next_name,'待安排成员') || '负责。'
        || CASE WHEN actor IS NOT NULL AND actor<>p.target_member_id THEN '（舍长代确认）' ELSE '' END END;
    should_alert := recipient.id IS DISTINCT FROM actor OR (k='POLL_APPROVED' AND recipient.id=p.target_member_id);
    INSERT INTO public.member_notifications(event_id,dorm_id,member_id,kind,task_id,poll_id,title,body,alert)
      VALUES(eid,p.dorm_id,recipient.id,k,t.id,p.id,heading,content,should_alert) RETURNING id INTO nid;
    -- Keep a personal record for the actor, suppress ordinary self push echoes.
    IF should_alert THEN
      INSERT INTO dorm_private.notification_outbox(notification_id,expires_at)
        VALUES(nid,CASE WHEN k='POLL_STARTED' THEN p.expires_at ELSE now()+interval '24 hours' END);
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_poll_event ON public.polls;
CREATE CONSTRAINT TRIGGER notify_poll_event AFTER INSERT OR UPDATE ON public.polls DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION dorm_private.record_notification_event();
DROP TRIGGER IF EXISTS notify_cleaning_event ON public.cleaning_logs;
CREATE CONSTRAINT TRIGGER notify_cleaning_event AFTER INSERT ON public.cleaning_logs DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION dorm_private.record_notification_event();

ALTER TABLE public.member_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.notification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.notification_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_notifications, dorm_private.notification_events, dorm_private.notification_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.member_notifications TO anon, authenticated;
DROP POLICY IF EXISTS own_notifications ON public.member_notifications;
CREATE POLICY own_notifications ON public.member_notifications FOR SELECT TO anon, authenticated USING (
  EXISTS (SELECT 1 FROM public.members m WHERE m.id=member_id AND m.dorm_id=member_notifications.dorm_id AND m.id=(SELECT dorm_private.current_member_id()))
);
CREATE OR REPLACE FUNCTION public.mark_notification_read(p_notification_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM dorm_private.lock_identity();
  UPDATE public.member_notifications n SET read_at=coalesce(n.read_at,now())
    WHERE n.id=p_notification_id AND EXISTS (SELECT 1 FROM public.members m
      WHERE m.id=n.member_id AND m.dorm_id=n.dorm_id AND m.id=dorm_private.current_member_id());
  IF NOT FOUND THEN RAISE EXCEPTION '消息不存在或当前身份无权访问' USING ERRCODE='42501'; END IF;
END $$;
-- Scheduler-only entry point, same dorm lock order as business RPCs. No client execute grant.
CREATE OR REPLACE FUNCTION dorm_private.expire_due_notification_polls() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE d uuid; count_dorms integer := 0;
BEGIN
  FOR d IN SELECT DISTINCT dorm_id FROM public.polls WHERE status='ACTIVE' AND expires_at<=now() ORDER BY dorm_id LOOP
    PERFORM 1 FROM public.dorm_groups WHERE id=d FOR UPDATE;
    PERFORM dorm_private.expire_polls(d); count_dorms := count_dorms+1;
  END LOOP;
  RETURN count_dorms;
END $$;
REVOKE ALL ON FUNCTION dorm_private.capture_notification_actor(), dorm_private.record_notification_event(),
  dorm_private.expire_due_notification_polls(), public.mark_notification_read(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(uuid) TO anon, authenticated;
-- Cron setup is a separate, explicit rollout step after verification; no historical push backfill.


CREATE FUNCTION public.read_member_messages(p_dorm_id uuid,p_member_id uuid,p_notification_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM dorm_private.lock_identity();
  PERFORM dorm_private.require_actor(p_dorm_id,p_member_id);
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(n)) FROM (
    SELECT id,dorm_id,member_id,kind,task_id,poll_id,title,body,created_at,read_at,alert
    FROM public.member_notifications WHERE dorm_id=p_dorm_id AND member_id=p_member_id
      AND (p_notification_id IS NULL OR id=p_notification_id)
    ORDER BY created_at DESC,id DESC LIMIT 50) n),'[]'::jsonb),
    'unread',(SELECT count(*) FROM public.member_notifications WHERE dorm_id=p_dorm_id AND member_id=p_member_id AND read_at IS NULL)) INTO result;
  RETURN result;
END $$;
CREATE FUNCTION public.sync_dorm(p_dorm_id uuid,p_member_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE details jsonb;
BEGIN
  PERFORM dorm_private.lock_identity();
  PERFORM dorm_private.require_actor(p_dorm_id,p_member_id);
  details:=dorm_private.get_dorm_details(p_dorm_id);
  SET CONSTRAINTS public.notify_poll_event,public.notify_cleaning_event IMMEDIATE;
  RETURN jsonb_build_object('details',details,'notifications',public.read_member_messages(p_dorm_id,p_member_id));
END $$;
REVOKE ALL ON FUNCTION public.read_member_messages(uuid,uuid,uuid),public.sync_dorm(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_member_messages(uuid,uuid,uuid),public.sync_dorm(uuid,uuid) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
