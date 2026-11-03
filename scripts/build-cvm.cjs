// Assemble an isolated fresh-database bootstrap from immutable reviewed migrations.
// No existing CloudBase/Supabase migrations or production data are edited.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist/cvm');
fs.mkdirSync(out, { recursive: true });
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const adapt = sql => sql.replaceAll('susu-example-project', 'susu-cvm-test');
const migrations = [
  '20261101075200_business_core.sql', '20261101075201_business_notifications.sql',
  '20261101075202_business_observability.sql', '20261101082500_diagnostic_member_attribution.sql',
  '20261101101000_manual_task_rosters.sql', '20261101111500_notification_delivery.sql',
  '20261101113900_notification_health.sql',
];
const roles = `DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='susu_api') THEN CREATE ROLE susu_api LOGIN NOINHERIT; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='susu_worker') THEN CREATE ROLE susu_worker LOGIN NOINHERIT; END IF;
END $$;
GRANT anon TO susu_api;
GRANT service_role TO susu_worker;
`;
const identity = `CREATE SCHEMA auth;
REVOKE ALL ON SCHEMA auth FROM PUBLIC;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb;
$$;
CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'sub'; $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role'; $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA auth FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO anon,authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon,authenticated;
`;
const bootstrap = `\\set ON_ERROR_STOP on
-- Fresh disposable susu_cvm_test ONLY. Refuse an initialized or unrelated database.
BEGIN;
DO $$ BEGIN
  IF current_database() NOT IN ('susu_cvm_test','susu_cvm_restore_test','susu_cvm_ci')
    OR to_regnamespace('dorm_private') IS NOT NULL OR to_regnamespace('cvm_auth') IS NOT NULL
    OR to_regnamespace('auth') IS NOT NULL THEN
    RAISE EXCEPTION 'CVM bootstrap requires a fresh designated test database';
  END IF;
END $$;
${roles}
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
${identity}
${migrations.map(file => `-- SOURCE: ${file}\n${adapt(read('cloudbase/migrations/' + file))}`).join('\n')}
${read('backend/cvm/auth.sql')}
CREATE TABLE cvm_auth.schema_version(version text PRIMARY KEY);
INSERT INTO cvm_auth.schema_version VALUES('cvm-test-1');
REVOKE ALL ON cvm_auth.schema_version FROM PUBLIC,anon,authenticated,susu_api,susu_worker;
COMMIT;
`;
const incrementalDir = path.join(root, 'backend/cvm/migrations');
const incremental = fs.readdirSync(incrementalDir).filter(f => /^\d+_[a-z_]+\.sql$/.test(f)).sort();
fs.mkdirSync(path.join(out, 'migrations'), { recursive: true });
for (const file of incremental) fs.copyFileSync(path.join(incrementalDir, file), path.join(out, 'migrations', file));
fs.writeFileSync(path.join(out, 'bootstrap.sql'), bootstrap + incremental.map(f => read('backend/cvm/migrations/' + f)).join('\n'));
// The existing 3-stage regression retains its historical upgrade order. It runs
// in a second disposable DB, NOT the deployed database or auth-session FK schema.
function inline(file) {
  return read(file).replace(/^\\ir (.+)$/gm, (_, relative) => inline(path.posix.normalize(path.posix.join(path.posix.dirname(file), relative.trim()))));
}
const rosterTest = read('tests/cloudbase.roster.integration.sql');
const regression = adapt(inline('tests/cloudbase.notifications.integration.sql') + '\n' + rosterTest.slice(rosterTest.indexOf('DO $$')))
  .replace(/^CREATE ROLE (anon|authenticated|service_role) NOLOGIN;$/gm, '');
fs.writeFileSync(path.join(out, 'business-regression.sql'), `\\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'susu_cvm_regression' OR to_regnamespace('dorm_private') IS NOT NULL THEN
RAISE EXCEPTION 'Requires fresh susu_cvm_regression'; END IF; END $$;
${roles}\n${regression}`);
for (const file of fs.readdirSync(path.join(root, 'backend/cvm'))) {
  if (file.endsWith('.cjs') || file.endsWith('.service') || file.endsWith('.timer') || file.endsWith('.sh') || file === 'package.json') {
    fs.copyFileSync(path.join(root, 'backend/cvm', file), path.join(out, file));
  }
}
fs.copyFileSync(path.join(root, 'backend/cvm/pnpm-lock.yaml'), path.join(out, 'pnpm-lock.yaml'));
// pg has only portable JS dependencies. Flatten this isolated lockfile's modules
// so the CVM needs neither a package manager nor network access during deploy.
const modules = path.join(out, 'node_modules');
fs.rmSync(modules, { recursive: true, force: true }); fs.mkdirSync(modules);
const store = path.join(root, 'backend/cvm/node_modules/.pnpm');
for (const entry of fs.readdirSync(store, { withFileTypes: true }).filter(e => e.isDirectory())) {
  const nested = path.join(store, entry.name, 'node_modules');
  if (!fs.existsSync(nested)) continue;
  for (const pkg of fs.readdirSync(nested, { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== 'node_modules')) {
    if (pkg.name.startsWith('@')) throw Error('Scoped dependency requires packaging review');
    const target = path.join(modules, pkg.name);
    if (fs.existsSync(target)) throw Error('Duplicate dependency requires packaging review: ' + pkg.name);
    fs.cpSync(path.join(nested, pkg.name), target, { recursive: true, dereference: true });
  }
}
if (!fs.existsSync(path.join(modules, 'pg'))) throw Error('Install backend/cvm with --ignore-workspace first');
const sources = ['cloudbase/functions/notification-worker/worker.ts', 'supabase/functions/_shared/pushCore.ts'];
const checked = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'commonjs', '--lib', 'ES2022,DOM', ...sources], { cwd: root, stdio: 'inherit' });
if (checked.status !== 0) process.exit(checked.status ?? 1);
for (const source of sources) {
  const code = read(source).replaceAll('../../../supabase/functions/_shared/pushCore', './pushCore.cjs');
  fs.writeFileSync(path.join(out, path.basename(source, '.ts') + '.cjs'), ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, strict: true },
  }).outputText);
}
const contentHash = createHash('sha256');
for (const file of fs.readdirSync(out).sort()) {
  if (file !== 'BUILD.json' && fs.statSync(path.join(out, file)).isFile()) {
    contentHash.update(file); contentHash.update(fs.readFileSync(path.join(out, file)));
  }
}
for (const file of incremental) { contentHash.update(file); contentHash.update(fs.readFileSync(path.join(incrementalDir, file))); }
fs.writeFileSync(path.join(out, 'BUILD.json'), JSON.stringify({
  sourceCommit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim(),
  contentSha256: contentHash.digest('hex'), mode: 'isolated-cvm-test', schema: 'cvm-test-1',
}, null, 2) + '\n');
console.log('CVM test backend assembled in dist/cvm (loopback only; push disabled).');
