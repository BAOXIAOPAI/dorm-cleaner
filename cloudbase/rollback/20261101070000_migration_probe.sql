-- Synthetic probe only; inspect/export any evidence before removal.
DROP FUNCTION public.susu_migration_probe(text,text,uuid);
DROP FUNCTION susu_migration_private.require_subject();
DROP TABLE susu_migration_private.probes;
DROP SCHEMA susu_migration_private;
-- Keep pgcrypto: other migrations may depend on it.
NOTIFY pgrst, 'reload schema';
