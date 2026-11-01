DROP FUNCTION public.susu_migration_session_info();
NOTIFY pgrst, 'reload schema';
