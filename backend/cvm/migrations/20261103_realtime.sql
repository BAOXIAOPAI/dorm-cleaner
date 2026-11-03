-- Additive migration. Back up the existing database before applying this file.
BEGIN;
DO $$ BEGIN
  IF current_database() NOT IN ('susu_cvm_test','susu_cvm_ci','susu_cvm_restore_test')
    OR to_regclass('cvm_auth.schema_version') IS NULL THEN
    RAISE EXCEPTION 'Requires an initialized designated CVM database';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('susu:cvm:migration',0));
END $$;
CREATE TABLE IF NOT EXISTS cvm_auth.migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON cvm_auth.migrations FROM PUBLIC,anon,authenticated,susu_api,susu_worker;
INSERT INTO cvm_auth.migrations(version) VALUES('20261103_realtime');

CREATE FUNCTION cvm_auth.authorize_realtime(p_hash text,p_dorm_id uuid,p_member_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM cvm_auth.sessions s
    JOIN dorm_private.member_sessions b ON b.auth_subject=s.subject AND b.environment='susu-cvm-test'
    JOIN public.members m ON m.id=b.member_id
    WHERE s.token_hash=p_hash AND s.expires_at>now() AND m.id=p_member_id AND m.dorm_id=p_dorm_id);
$$;
REVOKE ALL ON FUNCTION cvm_auth.authorize_realtime(text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION cvm_auth.authorize_realtime(text,uuid,uuid) TO susu_api;

-- Transactional hints contain only an internal dorm pointer, never business data.
-- PostgreSQL coalesces identical channel/payload notifications within a transaction.
CREATE FUNCTION cvm_auth.notify_dorm_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item jsonb; did uuid;
BEGIN
  FOR item IN SELECT value FROM jsonb_array_elements(CASE TG_OP
    WHEN 'INSERT' THEN jsonb_build_array(to_jsonb(NEW))
    WHEN 'DELETE' THEN jsonb_build_array(to_jsonb(OLD))
    ELSE jsonb_build_array(to_jsonb(OLD),to_jsonb(NEW)) END) LOOP
    did:=NULL;
    IF TG_TABLE_NAME='dorm_groups' THEN did:=(item->>'id')::uuid;
    ELSIF item ? 'dorm_id' THEN did:=(item->>'dorm_id')::uuid;
    ELSIF TG_TABLE_NAME='member_sessions' THEN
      SELECT dorm_id INTO did FROM public.members WHERE id=(item->>'member_id')::uuid;
    ELSIF TG_TABLE_NAME='poll_votes' THEN
      SELECT dorm_id INTO did FROM public.polls WHERE id=(item->>'poll_id')::uuid;
    ELSE
      SELECT dorm_id INTO did FROM public.tasks WHERE id=(item->>'task_id')::uuid;
    END IF;
    IF did IS NOT NULL THEN PERFORM pg_notify('susu_dorm_events',did::text); END IF;
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION cvm_auth.notify_dorm_change() FROM PUBLIC,anon,authenticated,susu_api,susu_worker,service_role;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['dorm_groups','members','tasks','task_rosters','polls','poll_votes','cleaning_logs','member_notifications'] LOOP
    EXECUTE format('CREATE TRIGGER cvm_realtime_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION cvm_auth.notify_dorm_change()',t);
  END LOOP;
END $$;
CREATE TRIGGER cvm_realtime_binding AFTER INSERT OR UPDATE OR DELETE ON dorm_private.member_sessions
  FOR EACH ROW EXECUTE FUNCTION cvm_auth.notify_dorm_change();

CREATE FUNCTION cvm_auth.notify_push_ready() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.status='pending' THEN PERFORM pg_notify('susu_push_ready',''); END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION cvm_auth.notify_push_ready() FROM PUBLIC,anon,authenticated,susu_api,susu_worker,service_role;
CREATE TRIGGER cvm_push_ready AFTER INSERT ON dorm_private.notification_outbox
  FOR EACH ROW EXECUTE FUNCTION cvm_auth.notify_push_ready();
COMMIT;
