-- Operational rollout for the EXISTING example-project project.
-- Apply only after both notification migrations and push_scheduler_gate migration.
-- Extensions pg_cron and pg_net must already be enabled. No transport is enabled here.
-- Named cron.schedule calls update only these exact jobs when reapplied.
BEGIN;
SELECT cron.schedule('susu-expire-notification-polls','* * * * *',
  $job$SELECT dorm_private.expire_due_notification_polls();$job$);
SELECT cron.schedule('susu-dispatch-push-notifications','* * * * *',
  $job$SELECT dorm_private.dispatch_push_notifications('example-project');$job$);
-- Cron timezone verified as GMT: 19:15 UTC = 03:15 Asia/Shanghai the following day.
SELECT cron.schedule('susu-cleanup-observability','15 19 * * *',
  $job$SELECT dorm_private.cleanup_observability();$job$);
COMMIT;
