// Reuse the reviewed business state machine without editing the Supabase source.
// Frozen migration output: --check detects source drift; --write is preparation only.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function replaceOnce(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`Source contract changed: ${from.slice(0, 70)}`);
  return text.replace(from, () => to);
}
const env = 'susu-example-project';
function core() {
  let sql = read('docs/DATABASE.sql');
  sql = sql.slice(sql.indexOf('DO $$'), sql.indexOf('-- No direct client writes.'));
  sql = sql.replace('ALTER EXTENSION pgcrypto SET SCHEMA extensions;\n', '');
  sql = sql.replace('GRANT USAGE ON SCHEMA dorm_private TO authenticated;', 'GRANT USAGE ON SCHEMA dorm_private TO anon, authenticated;');
  sql = replaceOnce(sql, '  auth_user_id uuid NOT NULL REFERENCES auth.users(id),\n', '');
  sql = replaceOnce(sql, 'UNIQUE (dorm_id, name), UNIQUE (dorm_id, auth_user_id)', 'UNIQUE (dorm_id, name)');
  sql = replaceOnce(sql, 'CREATE INDEX members_auth_idx ON public.members(auth_user_id, dorm_id);', `
CREATE TABLE dorm_private.member_sessions (
  environment text NOT NULL DEFAULT '${env}' CHECK (environment='${env}'),
  auth_subject text NOT NULL CHECK (auth_subject NOT IN ('anon','service_account')),
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(environment,auth_subject), UNIQUE(member_id)
);
CREATE INDEX member_sessions_member ON dorm_private.member_sessions(member_id);
ALTER TABLE dorm_private.member_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dorm_private.member_sessions FROM PUBLIC,anon,authenticated;
${read('cloudbase/migrations/20261101072000_verified_subject.sql').slice(
    read('cloudbase/migrations/20261101072000_verified_subject.sql').indexOf('CREATE OR REPLACE FUNCTION'),
    read('cloudbase/migrations/20261101072000_verified_subject.sql').indexOf('NOTIFY pgrst'))
    .replaceAll('susu_migration_private','dorm_private')}
CREATE FUNCTION dorm_private.lock_identity() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('susu:identity:' || dorm_private.require_subject(),0));
END $$;
CREATE FUNCTION dorm_private.current_member_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT member_id FROM dorm_private.member_sessions WHERE environment='${env}'
    AND auth_subject=dorm_private.require_subject();
$$;`);
  sql = replaceOnce(sql, 'WHERE dorm_id = p_dorm_id AND auth_user_id = (SELECT auth.uid())', 'WHERE dorm_id = p_dorm_id AND id = (SELECT dorm_private.current_member_id())');
  sql = sql.replaceAll('m.auth_user_id = (SELECT auth.uid())', 'm.id = (SELECT dorm_private.current_member_id())');
  sql = replaceOnce(sql, 'WHERE id = p_actor_id AND dorm_id = p_dorm_id AND auth_user_id = auth.uid()', 'WHERE id = p_actor_id AND dorm_id = p_dorm_id AND id = dorm_private.current_member_id()');
  const start = sql.indexOf('CREATE FUNCTION dorm_private.join_or_create_dorm(');
  const end = sql.indexOf('CREATE FUNCTION dorm_private.get_dorm_details(', start);
  let join = read('docs/migrations/20261029_empty_new_dorm.sql');
  join = join.slice(join.indexOf('CREATE OR REPLACE FUNCTION'), join.lastIndexOf('COMMIT;'));
  join = join.replace('CREATE OR REPLACE FUNCTION', 'CREATE FUNCTION');
  join = replaceOnce(join, "IF auth.uid() IS NULL THEN RAISE EXCEPTION '请先登录' USING ERRCODE = '42501'; END IF;", 'PERFORM dorm_private.require_subject();');
  join = join.replaceAll('dorm_id, auth_user_id, name, role', 'dorm_id, name, role')
    .replaceAll('v_dorm.id, auth.uid(), v_name', 'v_dorm.id, v_name');
  join = replaceOnce(join, "jsonb_build_object('error', 'PIN 尝试过多，请 15 分钟后重试')", "jsonb_build_object('error', 'PIN_LOCKED')");
  join = replaceOnce(join, "jsonb_build_object('error', '昵称已存在且 PIN 不匹配（连续失败 5 次会锁定 15 分钟）')", "jsonb_build_object('error', 'PIN_INVALID')");
  const oldConflict = join.indexOf('      IF EXISTS (SELECT 1 FROM public.members WHERE dorm_id = v_dorm.id AND auth_user_id = auth.uid() AND id <> v_member.id)');
  const oldUpdateEnd = join.indexOf('      UPDATE dorm_private.member_credentials SET failed_attempts = 0', oldConflict);
  if (oldConflict < 0 || oldUpdateEnd < 0) throw new Error('Missing old identity binding');
  join = join.slice(0, oldConflict) + join.slice(oldUpdateEnd);
  const oldCreateConflict = "      IF EXISTS (SELECT 1 FROM public.members WHERE dorm_id = v_dorm.id AND auth_user_id = auth.uid()) THEN\n        RAISE EXCEPTION '此设备已登录本宿舍，请先退出再创建新成员';\n      END IF;\n";
  join = replaceOnce(join, oldCreateConflict, '');
  join = replaceOnce(join, "  RETURN jsonb_build_object('dorm',", `  DELETE FROM dorm_private.member_sessions WHERE member_id=v_member.id
    AND auth_subject<>dorm_private.require_subject();
  INSERT INTO dorm_private.member_sessions(environment,auth_subject,member_id)
    VALUES('${env}',dorm_private.require_subject(),v_member.id)
    ON CONFLICT(environment,auth_subject) DO UPDATE SET member_id=EXCLUDED.member_id,updated_at=now();
  RETURN jsonb_build_object('dorm',`);
  sql = sql.slice(0, start) + join + sql.slice(end);
  // Keep the reviewed, per-table RLS policies; only the identity predicate changes.
  const original = read('docs/DATABASE.sql');
  let grants = original.slice(original.indexOf('-- No direct client writes.'), original.indexOf('-- Public RPC wrappers'));
  grants = grants.replaceAll('TO authenticated', 'TO anon, authenticated');
  sql += grants;
  const wrappers = original.slice(original.indexOf('CREATE FUNCTION public.join_or_create_dorm('), original.indexOf('-- Supabase/PostgreSQL may grant'));
  sql += wrappers.replaceAll('SECURITY INVOKER', 'SECURITY DEFINER').replaceAll('LANGUAGE sql', 'LANGUAGE plpgsql')
    .replaceAll('AS $$ SELECT dorm_private.', () => 'AS $$ BEGIN PERFORM dorm_private.lock_identity(); RETURN dorm_private.')
    .replaceAll('); $$;', () => '); END $$;');
  sql += `
CREATE FUNCTION public.restore_member_session(p_dorm_id uuid,p_member_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE m public.members;
BEGIN
  PERFORM dorm_private.lock_identity();
  SELECT * INTO m FROM public.members WHERE id=p_member_id AND dorm_id=p_dorm_id
    AND id=dorm_private.current_member_id();
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('dorm',dorm_private.dorm_json(m.dorm_id),'member',dorm_private.member_json(m));
END $$;
CREATE FUNCTION public.logout_member_session() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM dorm_private.lock_identity();
  DELETE FROM dorm_private.member_sessions WHERE environment='${env}' AND auth_subject=dorm_private.require_subject();
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA dorm_private FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION dorm_private.is_member(uuid),dorm_private.can_read_task(uuid),dorm_private.can_read_poll(uuid) TO anon,authenticated;
`;
  const publicNames = [...sql.matchAll(/CREATE FUNCTION public\.([a-z_]+)\(([^)]*)\)/g)].map(m => `${m[1]}(${m[2].split(',').map(p => p.trim().split(/\s+/).slice(1).join(' ')).filter(Boolean).join(',')})`);
  for (const name of publicNames) sql += `REVOKE ALL ON FUNCTION public.${name} FROM PUBLIC,anon,authenticated;\nGRANT EXECUTE ON FUNCTION public.${name} TO anon,authenticated;\n`;
  if (sql.includes('auth_user_id') || sql.includes('REFERENCES auth.users')) throw new Error('Old auth association survived');
  return '-- CloudBase isolated business environment. No data import, Realtime or scheduler.\n' + sql + "NOTIFY pgrst, 'reload schema';\n";
}
function notifications() {
  let sql = read('docs/migrations/20261029_notification_foundation.sql').replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
  sql = sql.replaceAll('auth_user_id = auth.uid()', 'id = dorm_private.current_member_id()')
    .replaceAll('m.auth_user_id=auth.uid()', 'm.id=dorm_private.current_member_id()')
    .replaceAll('m.auth_user_id=(SELECT auth.uid())', 'm.id=(SELECT dorm_private.current_member_id())')
    .replaceAll('TO authenticated', 'TO anon, authenticated');
  sql = replaceOnce(sql, 'BEGIN\n  UPDATE public.member_notifications n', 'BEGIN\n  PERFORM dorm_private.lock_identity();\n  UPDATE public.member_notifications n');
  // Explicit member argument prevents stale same-installation requests being reattributed after PIN switching.
  sql += `
CREATE FUNCTION public.read_member_messages(p_dorm_id uuid,p_member_id uuid,p_notification_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  PERFORM dorm_private.lock_identity();
  PERFORM dorm_private.require_actor(p_dorm_id,p_member_id);
  SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(n)) FROM (
    SELECT id,dorm_id,member_id,kind,task_id,poll_id,title,body,created_at,read_at,alert
    FROM public.member_notifications WHERE dorm_id=p_dorm_id AND member_id=p_member_id
      AND (p_notification_id IS NULL OR id=p_notification_id)
    ORDER BY created_at DESC,id DESC LIMIT 50) n),'[]'::jsonb),
    'unread',(SELECT count(*) FROM public.member_notifications WHERE dorm_id=p_dorm_id AND member_id=p_member_id AND read_at IS NULL)) INTO result;
  RETURN result;
END $$;
CREATE FUNCTION public.sync_dorm(p_dorm_id uuid,p_member_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE details jsonb;
BEGIN
  PERFORM dorm_private.lock_identity();
  PERFORM dorm_private.require_actor(p_dorm_id,p_member_id);
  details:=dorm_private.get_dorm_details(p_dorm_id);
  SET CONSTRAINTS public.notify_poll_event,public.notify_cleaning_event IMMEDIATE;
  RETURN jsonb_build_object('details',details,'notifications',public.read_member_messages(p_dorm_id,p_member_id));
END $$;
REVOKE ALL ON FUNCTION public.read_member_messages(uuid,uuid,uuid),public.sync_dorm(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.read_member_messages(uuid,uuid,uuid),public.sync_dorm(uuid,uuid) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
`;
  return sql;
}
function observability() {
  const original = read('docs/migrations/20261030_push_delivery.sql');
  let sql = original.slice(original.indexOf('CREATE TABLE'), original.indexOf('CREATE OR REPLACE FUNCTION dorm_private.revoke_rebound_push_installations()'));
  sql = sql.replaceAll('auth_user_id uuid NOT NULL REFERENCES auth.users(id)', 'auth_subject text NOT NULL').replaceAll('auth_user_id', 'auth_subject');
  sql = replaceOnce(sql, 'AND auth_subject=auth.uid() FOR UPDATE', 'AND id=dorm_private.current_member_id() FOR UPDATE');
  sql = sql.replaceAll('m.auth_subject=auth.uid()', 'm.id=dorm_private.current_member_id()');
  sql = sql.replaceAll("  IF auth.uid() IS NULL THEN RAISE EXCEPTION '请先登录' USING ERRCODE='42501'; END IF;", '  PERFORM dorm_private.lock_identity();');
  // One installation cannot be taken over just by learning its ID.
  sql = replaceOnce(sql, '  IF NOT FOUND AND (SELECT count(*)', `  IF FOUND AND prior.auth_subject<>dorm_private.require_subject() THEN
    RAISE EXCEPTION 'Device belongs to another identity' USING ERRCODE='42501';
  END IF;
  IF NOT FOUND AND (SELECT count(*)`);
  let diagnostic = original.slice(original.indexOf('CREATE OR REPLACE FUNCTION public.submit_diagnostic_report'), original.indexOf('ALTER TABLE dorm_private.push_delivery_config ENABLE'));
  diagnostic = diagnostic.replaceAll('auth_user_id', 'auth_subject');
  diagnostic = replaceOnce(diagnostic, 'submit_diagnostic_report(p_report jsonb)', 'submit_diagnostic_report(p_report jsonb,p_member_id uuid)');
  diagnostic = replaceOnce(diagnostic, " IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.members WHERE auth_subject=auth.uid()) THEN RAISE EXCEPTION '请先进入寝室再上传日志' USING ERRCODE='42501'; END IF;", ` PERFORM dorm_private.lock_identity();
 IF p_member_id IS NULL OR p_member_id IS DISTINCT FROM dorm_private.current_member_id() THEN RAISE EXCEPTION 'Stale member identity' USING ERRCODE='42501'; END IF;`);
  diagnostic = diagnostic.replace("'supabaseClient.ts',", "'supabaseClient.ts','cloudbaseHttpCore.ts','cloudbaseDataProvider.ts','cloudbaseClient.ts','cloudbaseSync.ts',");
  sql += diagnostic + `
CREATE FUNCTION dorm_private.revoke_member_session_devices() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF TG_OP='DELETE' OR NEW.member_id IS DISTINCT FROM OLD.member_id THEN
    UPDATE dorm_private.push_installations SET active=false,binding_epoch=binding_epoch+1,updated_at=now()
      WHERE auth_subject=OLD.auth_subject AND active;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_member_devices AFTER UPDATE OR DELETE ON dorm_private.member_sessions
FOR EACH ROW EXECUTE FUNCTION dorm_private.revoke_member_session_devices();
ALTER TABLE dorm_private.push_delivery_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.push_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.push_delivery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE dorm_private.diagnostic_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dorm_private.push_delivery_config,dorm_private.push_installations,dorm_private.push_delivery_attempts,dorm_private.diagnostic_reports FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.register_push_installation(uuid,uuid,uuid,text,text),public.unregister_push_installation(uuid),public.submit_diagnostic_report(jsonb,uuid),dorm_private.cleanup_observability(),dorm_private.revoke_member_session_devices() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_push_installation(uuid,uuid,uuid,text,text),public.unregister_push_installation(uuid),public.submit_diagnostic_report(jsonb,uuid) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
`;
  return '-- Device registration and safe diagnostic upload only. Sending remains disabled.\n' + sql;
}
const outputs = {
  'cloudbase/migrations/20261101075200_business_core.sql': core(),
  'cloudbase/migrations/20261101075201_business_notifications.sql': notifications(),
  'cloudbase/migrations/20261101075202_business_observability.sql': observability(),
};
if (require.main === module) for (const [file, sql] of Object.entries(outputs)) {
  if (process.argv.includes('--write')) fs.writeFileSync(path.join(root, file), sql);
  else if (read(file) !== sql) throw new Error(`Frozen CloudBase migration drift: ${file}`);
}
module.exports = { outputs };
