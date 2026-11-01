-- Actual anonymous access tokens reach PG with role=anon, a real sub, aud,
-- exp and is_anonymous. The newly issued subjects are NOT in auth.users on
-- this environment. Do not invent auth rows or reference auth.users.id.
-- Trust only gateway-verified JWT claims, never caller-supplied identity args.
CREATE OR REPLACE FUNCTION susu_migration_private.require_subject() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_sub text := auth.uid(); v_jwt jsonb := auth.jwt();
BEGIN
  IF v_sub IS NULL OR v_sub IN ('anon', 'service_account')
    OR (v_jwt->>'aud') IS DISTINCT FROM 'susu-example-project'
    OR coalesce(auth.role(), '') NOT IN ('anon', 'authenticated')
    OR (auth.role() = 'anon' AND (v_jwt->>'is_anonymous') IS DISTINCT FROM 'true')
    OR (CASE WHEN coalesce(v_jwt->>'exp', '') ~ '^[0-9]{1,12}$'
      THEN (v_jwt->>'exp')::bigint <= extract(epoch FROM now())
      ELSE true END)
  THEN
    RAISE EXCEPTION 'Real user session required' USING ERRCODE = '42501';
  END IF;
  RETURN v_sub;
END $$;
REVOKE ALL ON FUNCTION susu_migration_private.require_subject() FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
