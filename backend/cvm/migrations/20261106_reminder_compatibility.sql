-- Preserve the deployed 0.3.8 inbox contract; internal event kinds stay unchanged.
BEGIN;
DO $$ BEGIN
  IF current_database() NOT IN ('susu_cvm_test','susu_cvm_ci','susu_cvm_restore_test')
    OR to_regclass('cvm_auth.migrations') IS NULL THEN
    RAISE EXCEPTION 'Requires an initialized designated CVM database';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('susu:cvm:migration',0));
END $$;
INSERT INTO cvm_auth.migrations(version) VALUES('20261106_reminder_compatibility');
CREATE OR REPLACE FUNCTION public.read_member_messages(p_dorm_id uuid,p_member_id uuid,p_notification_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM dorm_private.lock_identity();
  PERFORM dorm_private.require_actor(p_dorm_id,p_member_id);
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(n)) FROM (
    SELECT id,dorm_id,member_id,CASE WHEN kind='POLL_REMINDER' THEN 'POLL_STARTED' ELSE kind END AS kind,task_id,poll_id,title,body,created_at,read_at,alert
    FROM public.member_notifications WHERE dorm_id=p_dorm_id AND member_id=p_member_id
      AND (p_notification_id IS NULL OR id=p_notification_id)
    ORDER BY created_at DESC,id DESC LIMIT 50) n),'[]'::jsonb),
    'unread',(SELECT count(*) FROM public.member_notifications WHERE dorm_id=p_dorm_id AND member_id=p_member_id AND read_at IS NULL)) INTO result;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.read_member_messages(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_member_messages(uuid,uuid,uuid) TO anon,authenticated;
COMMIT;
