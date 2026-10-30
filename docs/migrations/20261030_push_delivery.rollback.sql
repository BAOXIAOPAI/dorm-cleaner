-- Stop transport and uploads without deleting business data, personal messages, devices or reports.
-- First disable the deployed Edge Function scheduler and remove its exact Cron job.
BEGIN;
UPDATE dorm_private.push_delivery_config SET enabled=false,updated_at=now() WHERE singleton;
UPDATE dorm_private.notification_outbox SET status='held',claim_token=NULL,lease_until=NULL,last_error_code='DELIVERY_DISABLED'
  WHERE status IN ('pending','sending');
DROP TRIGGER IF EXISTS prepare_notification_delivery ON dorm_private.notification_outbox;
-- Keep revoke_rebound_push active so identity changes still revoke existing device bindings.
REVOKE EXECUTE ON FUNCTION public.register_push_installation(uuid,uuid,uuid,text,text),public.submit_diagnostic_report(jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.set_push_delivery_enabled(boolean),public.claim_push_notifications(integer),public.validate_push_claim(uuid,uuid),public.persist_push_request(uuid,uuid,jsonb),public.finish_push_notification(uuid,uuid,text,text,text),public.get_push_dispatch_configuration() FROM service_role;
-- Compatible before/after the one-use-token migration. Never restore the old
-- raw-secret authorizer while rolling back transport or a client build.
DO $$ BEGIN
 IF to_regprocedure('public.authorize_push_dispatch(text)') IS NOT NULL THEN
   EXECUTE 'REVOKE EXECUTE ON FUNCTION public.authorize_push_dispatch(text) FROM service_role';
 END IF;
 IF to_regprocedure('public.authorize_push_dispatch(text,text)') IS NOT NULL THEN
   EXECUTE 'REVOKE EXECUTE ON FUNCTION public.authorize_push_dispatch(text,text) FROM service_role';
 END IF;
 IF to_regprocedure('public.get_push_provider_credentials()') IS NOT NULL THEN
   EXECUTE 'REVOKE EXECUTE ON FUNCTION public.get_push_provider_credentials() FROM service_role';
 END IF;
END $$;
COMMIT;
-- unregister_push_installation remains available for safe logout. No private credentials are persisted by this migration.
