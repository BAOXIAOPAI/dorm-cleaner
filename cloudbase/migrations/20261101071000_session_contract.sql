-- Safe capability diagnostic. Never return claims, subject, tokens or account data.
CREATE FUNCTION public.susu_migration_session_info() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'hasSubject', auth.uid() IS NOT NULL,
    'publicSubject', coalesce(auth.uid() IN ('anon','service_account'), true),
    'role', auth.role(),
    'anonymous', auth.jwt()->>'is_anonymous' = 'true',
    'clientUser', auth.jwt()->>'client_type' = 'client_user',
    'environmentMatches', auth.jwt()->>'aud' = 'susu-example-project',
    'expPresent', auth.jwt() ? 'exp',
    'knownAuthUser', EXISTS (SELECT 1 FROM auth.users u WHERE u.sub = auth.uid())
  );
$$;
REVOKE ALL ON FUNCTION public.susu_migration_session_info() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.susu_migration_session_info() TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
