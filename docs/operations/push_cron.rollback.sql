-- Reversible transport stop. Keeps business data, messages, reports and Vault secrets.
BEGIN;
SELECT public.set_push_delivery_enabled(false);
DO $$
DECLARE job record;
BEGIN
 FOR job IN SELECT jobid FROM cron.job WHERE jobname IN (
   'susu-expire-notification-polls','susu-dispatch-push-notifications','susu-cleanup-observability') LOOP
   PERFORM cron.unschedule(job.jobid);
 END LOOP;
END $$;
COMMIT;
