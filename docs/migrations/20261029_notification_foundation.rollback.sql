-- Disable new event production without deleting personal messages or changing business data.
-- Take a backup first. Existing columns and notification records are intentionally retained.
BEGIN;
DROP TRIGGER IF EXISTS notify_poll_event ON public.polls;
DROP TRIGGER IF EXISTS notify_cleaning_event ON public.cleaning_logs;
DROP TRIGGER IF EXISTS capture_poll_actor ON public.polls;
DROP TRIGGER IF EXISTS capture_completion_actor ON public.cleaning_logs;
REVOKE EXECUTE ON FUNCTION public.mark_notification_read(uuid) FROM authenticated;
COMMIT;
-- If a Cron job was subsequently enabled, unschedule that specific job separately.
