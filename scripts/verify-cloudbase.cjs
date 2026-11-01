// Real client-token test against the isolated synthetic probe. No admin key.
require('./test.cjs');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { verificationEnv } = require('./cloudbase-verify-env.cjs');
const { CloudBaseHttpClient, CloudBaseHttpError } = require('../src/api/cloudbaseHttpCore.ts');
const env = verificationEnv();
const root = path.resolve(__dirname, '../dist/cloudbase-verification');
fs.mkdirSync(root, { recursive: true, mode: 0o700 });
const report = { at: new Date().toISOString(), phase: 'synthetic-only', checks: [] };
const pin = '649273'; // Synthetic fixture, never a user's PIN.
function client(actor, requests = []) {
  const file = path.join(root, `${actor}-auth.json`);
  return new CloudBaseHttpClient({ envId: env.EXPO_PUBLIC_CLOUDBASE_ENV_ID,
    publishableKey: env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY, randomUUID: () => crypto.randomUUID(),
    storage: {
      getItem: async () => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null,
      setItem: async (_key, value) => fs.writeFileSync(file, value, { mode: 0o600 }),
    }, fetch: async (url, options) => { requests.push(new URL(url).pathname); return fetch(url, options); },
  });
}
async function check(name, work) {
  await work(); report.checks.push({ name, passed: true }); console.log(`PASS ${name}`);
}
async function rejected(work, code) {
  await assert.rejects(work, error => error instanceof CloudBaseHttpError && error.code === code);
}
async function main() {
  const a = client('a'); const b = client('b'); let first; let second;
  await check('anonymous login and synthetic PIN RPC', async () => {
    first = await a.rpc('susu_migration_probe', { p_action: 'open', p_pin: pin });
    assert.equal(first.phase, 'synthetic-only'); assert.equal(first.role, 'anon');
    assert.match(first.probeId, /^[a-f0-9-]{36}$/);
    assert.deepEqual(Object.keys(first).sort(), ['phase', 'probeId', 'role', 'serverTime']);
    second = await b.rpc('susu_migration_probe', { p_action: 'open', p_pin: pin });
    assert.notEqual(second.probeId, first.probeId);
  });
  await check('PIN failure commits and correct PIN recovers', async () => {
    await rejected(() => a.rpc('susu_migration_probe', { p_action: 'verify_pin', p_pin: '000000' }), 'PIN_INVALID');
    await a.rpc('susu_migration_probe', { p_action: 'verify_pin', p_pin: pin });
  });
  await check('cross-identity probe access rejected', async () => {
    await rejected(() => b.rpc('susu_migration_probe', { p_action: 'read', p_probe_id: first.probeId }, { readOnly: true }), 'PERMISSION');
  });
  await check('public key cannot call authenticated RPC', async () => {
    const res = await fetch(`https://${env.EXPO_PUBLIC_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/susu_migration_probe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY}` },
      body: JSON.stringify({ p_action: 'read' }), signal: AbortSignal.timeout(15000),
    });
    assert.ok([401, 403].includes(res.status));
  });
  await check('restart restores session without registering another user', async () => {
    const requests = []; const restored = client('a', requests);
    const result = await restored.rpc('susu_migration_probe', { p_action: 'read' }, { readOnly: true });
    assert.equal(result.probeId, first.probeId);
    assert.deepEqual(requests, ['/v1/rdb/rest/rpc/susu_migration_probe']);
  });
  await check('refresh token rotates and retains identity', async () => {
    const before = await a.ensureSession(); const after = await a.ensureSession(true);
    assert.equal(after.subject, before.subject); assert.notEqual(after.accessToken, before.accessToken);
    assert.notEqual(after.refreshToken, before.refreshToken);
    const result = await a.rpc('susu_migration_probe', { p_action: 'read' }, { readOnly: true });
    assert.equal(result.probeId, first.probeId);
  });
  await check('local session exit retains random installation identity', async () => {
    await a.logout();
    const result = await a.rpc('susu_migration_probe', { p_action: 'read' }, { readOnly: true });
    assert.equal(result.probeId, first.probeId);
  });
  fs.writeFileSync(path.join(root, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  console.log(`Verified ${report.checks.length} real client checks; phone network acceptance is still required.`);
}
main().catch(error => {
  // Never print HTTP bodies, tokens, subjects, PINs or raw exception messages.
  console.error({ code: error instanceof CloudBaseHttpError ? error.code : 'CHECK_FAILED',
    phase: error instanceof CloudBaseHttpError ? error.phase : 'assertion', passed: report.checks.length });
  process.exitCode = 1;
});
