-- Additive rollout. No existing roster, vote, completion or notification is rewritten.
-- New clients use configure_task_roster; old update_task_roster keeps its old contract.
CREATE TABLE dorm_private.roster_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.members(id),
  poll_id uuid REFERENCES public.polls(id),
  previous_member_id uuid NOT NULL REFERENCES public.members(id),
  assigned_member_id uuid NOT NULL REFERENCES public.members(id),
  previous_order uuid[] NOT NULL, assigned_order uuid[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE dorm_private.roster_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dorm_private.roster_changes FROM PUBLIC,anon,authenticated;

-- Keep callers compatible, but joining/settlement no longer enrolls anyone.
CREATE OR REPLACE FUNCTION dorm_private.sync_roster(p_task_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM public.tasks WHERE id=p_task_id FOR UPDATE;
END $$;

CREATE FUNCTION public.configure_task_roster(p_task_id uuid,p_actor_id uuid,p_member_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_dorm uuid; t public.tasks; p public.polls; previous_member uuid; previous_order uuid[];
BEGIN
  PERFORM dorm_private.lock_identity();
  SELECT dorm_id INTO v_dorm FROM public.tasks WHERE id=p_task_id;
  PERFORM 1 FROM public.dorm_groups WHERE id=v_dorm FOR UPDATE;
  PERFORM dorm_private.require_actor(v_dorm,p_actor_id,true);
  PERFORM dorm_private.expire_polls(v_dorm);
  SELECT * INTO t FROM public.tasks WHERE id=p_task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '任务不存在'; END IF;
  IF cardinality(p_member_ids) IS NULL OR cardinality(p_member_ids)=0
    OR cardinality(p_member_ids)<>(SELECT count(DISTINCT id) FROM unnest(p_member_ids) ids(id))
    OR EXISTS(SELECT 1 FROM unnest(p_member_ids) ids(id) WHERE NOT EXISTS
      (SELECT 1 FROM public.members m WHERE m.id=ids.id AND m.dorm_id=v_dorm)) THEN
    RAISE EXCEPTION '排班成员无效或重复';
  END IF;
  SELECT member_id INTO previous_member FROM public.task_rosters WHERE task_id=p_task_id AND order_index=t.current_roster_index;
  SELECT array_agg(member_id ORDER BY order_index) INTO previous_order FROM public.task_rosters WHERE task_id=p_task_id;
  IF t.status IN ('VOTING','PENDING_CLEAN') THEN
    SELECT * INTO p FROM public.polls WHERE task_id=p_task_id
      AND status=CASE WHEN t.status='VOTING' THEN 'ACTIVE' ELSE 'APPROVED' END
      AND NOT EXISTS(SELECT 1 FROM public.cleaning_logs l WHERE l.poll_id=public.polls.id)
      ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '找不到本轮投票'; END IF;
    -- Only explicit leader reassignment may change this live target.
    -- Eligibility, threshold, votes, timestamps and finished polls remain intact.
    UPDATE public.polls SET target_member_id=p_member_ids[1],updated_at=now() WHERE id=p.id;
  END IF;
  DELETE FROM public.task_rosters WHERE task_id=p_task_id;
  INSERT INTO public.task_rosters(task_id,member_id,order_index)
    SELECT p_task_id,id,(ordinal-1)::integer FROM unnest(p_member_ids) WITH ORDINALITY ids(id,ordinal);
  UPDATE public.tasks SET current_roster_index=0,updated_at=now() WHERE id=p_task_id;
  INSERT INTO dorm_private.roster_changes(task_id,actor_id,poll_id,previous_member_id,assigned_member_id,previous_order,assigned_order)
    VALUES(p_task_id,p_actor_id,p.id,previous_member,p_member_ids[1],previous_order,p_member_ids);
  RETURN dorm_private.task_json(p_task_id);
END $$;
REVOKE ALL ON FUNCTION public.configure_task_roster(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.configure_task_roster(uuid,uuid,uuid[]) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
