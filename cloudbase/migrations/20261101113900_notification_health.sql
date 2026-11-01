-- Lightweight scheduler health without provisioning a separate logging service.
ALTER TABLE dorm_private.push_delivery_config ADD COLUMN maintenance_last_run_at timestamptz;
CREATE OR REPLACE FUNCTION public.maintain_notifications() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expired_dorms integer; cleaned boolean:=false;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('susu:notification-maintenance',0)) THEN
    RETURN jsonb_build_object('busy',true);
  END IF;
  expired_dorms:=dorm_private.expire_due_notification_polls();
  UPDATE dorm_private.push_delivery_config SET maintenance_next_cleanup_at=now()+interval '1 day'
    WHERE singleton AND (maintenance_next_cleanup_at IS NULL OR maintenance_next_cleanup_at<=now());
  IF FOUND THEN PERFORM dorm_private.cleanup_observability(); cleaned:=true; END IF;
  -- Only committed successful maintenance advances the private health timestamp.
  UPDATE dorm_private.push_delivery_config SET maintenance_last_run_at=now() WHERE singleton;
  RETURN jsonb_build_object('expiredDorms',expired_dorms,'cleaned',cleaned);
END $$;
REVOKE ALL ON FUNCTION public.maintain_notifications() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.maintain_notifications() TO service_role;
NOTIFY pgrst, 'reload schema';
