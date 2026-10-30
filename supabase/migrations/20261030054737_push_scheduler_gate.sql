-- Apply after docs/migrations/20261030_push_delivery.sql.
-- Only the database owner/Cron may invoke this gate. No credentials are returned.
-- Creating the function does not schedule jobs or enable transport.
-- Historical first gate: MUST be followed by push_dispatch_one_use_tokens.
-- That migration replaces the legacy credential header and does not depend on net ACLs.
BEGIN;
-- pg_net is platform-owned on hosted Supabase. Do not claim these grants can
-- be revoked by the project's postgres role; the follow-up uses one-use HMACs.
CREATE OR REPLACE FUNCTION dorm_private.dispatch_push_notifications(p_project_ref text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_project_ref IS NULL OR p_project_ref !~ '^[a-z0-9]{20}$' THEN
   RAISE EXCEPTION 'Invalid Supabase project reference' USING ERRCODE='22023';
 END IF;
 -- Fail closed until the following one-use authorization migration is applied.
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION dorm_private.dispatch_push_notifications(text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
