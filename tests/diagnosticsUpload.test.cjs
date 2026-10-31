const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const load = Module._load;
const values = new Map();
let sessionProvider = async () => ({ data: { session: { access_token: 'private-old-session-token' } }, error: null });
const client = { auth: { getSession: () => sessionProvider() } };
Module._load = function (name, parent, main) {
  if (parent?.filename.endsWith('/src/utils/appRuntime.ts')) {
    if (name === 'expo-constants') return { expoConfig: { version: '0.3.4', android: { versionCode: 7 } } };
    if (name === 'react-native') return { Platform: { OS: 'android', Version: 34 } };
  }
  if (parent?.filename.endsWith('/src/utils/diagnostics.ts')) {
    if (name === '@react-native-async-storage/async-storage') return { getItem: async key => values.get(key) ?? null, setItem: async (key, value) => { values.set(key, value); } };
    if (name === 'react-native') return { Platform: { OS: 'android', Version: 34 } };
    if (name === '../config') return { APP_CONFIG: { SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'public-client-key' } };
    if (name === '../api/supabaseClient') return { getSupabaseClient: () => client };
  }
  return load.call(this, name, parent, main);
};
const { setDiagnosticIdentity, recordDiagnostic, getDiagnosticSnapshot, uploadDiagnosticSnapshot } = require('../src/utils/diagnostics.ts');
Module._load = load;
const initialFetch = global.fetch;
test.after(() => { global.fetch = initialFetch; });
async function prepare(id) {
  setDiagnosticIdentity({ mode: 'cloud', dormId: `dorm-${id}`, memberId: `member-${id}` });
  await recordDiagnostic('sync', { code: 'NETWORK', message: 'PIN=654321 private-old-session-token' });
  return getDiagnosticSnapshot();
}

test('diagnostic upload only sends the safe report and fixes the request to its captured session', async () => {
  const snapshot = await prepare('a'); let calls = 0;
  assert.equal(snapshot.report.buildVersion, '7');
  assert.equal(snapshot.report.entries[0].buildVersion, '7');
  global.fetch = async (url, options) => {
    calls++; assert.equal(url, 'https://example.invalid/rest/v1/rpc/submit_diagnostic_report');
    assert.equal(options.headers.Authorization, 'Bearer private-old-session-token');
    const body = JSON.parse(options.body); assert.deepEqual(Object.keys(body), ['p_report']);
    for (const secret of ['private-old-session-token', 'PIN=', '654321', 'member-a', 'dorm-a', 'scope']) assert.ok(!options.body.includes(secret));
    setDiagnosticIdentity({ mode: 'cloud', dormId: 'dorm-b', memberId: 'member-b' });
    return { status: 200, ok: true, json: async () => ({ reportId: '11111111-1111-1111-1111-111111111111' }) };
  };
  const id = await uploadDiagnosticSnapshot(snapshot);
  assert.equal(id, '11111111-1111-1111-1111-111111111111'); assert.equal(calls, 1);
  assert.equal((await getDiagnosticSnapshot()).report.entries.length, 0);
});

test('a changed identity or login transition prevents a prepared report from being uploaded', async () => {
  const snapshot = await prepare('c'); let calls = 0; global.fetch = async () => { calls++; throw new Error('must not run'); };
  setDiagnosticIdentity(null);
  await assert.rejects(uploadDiagnosticSnapshot(snapshot), error => error.code === 'AUTH_REQUIRED');
  assert.equal(calls, 0);
  const next = await prepare('d'); let resolveSession;
  sessionProvider = () => new Promise(resolve => { resolveSession = resolve; });
  const inFlight = uploadDiagnosticSnapshot(next);
  setDiagnosticIdentity({ mode: 'cloud', dormId: 'dorm-e', memberId: 'member-e' });
  resolveSession({ data: { session: { access_token: 'new-session-secret' } }, error: null });
  await assert.rejects(inFlight, error => error.code === 'AUTH_REQUIRED'); assert.equal(calls, 0);
  sessionProvider = async () => ({ data: { session: { access_token: 'private-old-session-token' } }, error: null });
});

test('cloud failures do not delete local logs or leak server error text', async () => {
  const snapshot = await prepare('f');
  const ids = snapshot.report.entries.map(entry => entry.id);
  for (const [status, code] of [[429, 'RATE_LIMITED'], [401, 'AUTH_REQUIRED'], [503, 'NETWORK']]) {
    global.fetch = async () => ({ status, ok: false, json: async () => ({ message: 'server body contains private-token' }) });
    await assert.rejects(uploadDiagnosticSnapshot(snapshot), error => error.code === code && !error.message.includes('private-token'));
    assert.deepEqual((await getDiagnosticSnapshot()).report.entries.map(entry => entry.id), ids);
  }
  global.fetch = async () => ({ status: 200, ok: true, json: async () => ({ reportId: 'private-token-invalid-id' }) });
  await assert.rejects(uploadDiagnosticSnapshot(snapshot), error => error.code === 'INVALID_RESPONSE');
  assert.deepEqual((await getDiagnosticSnapshot()).report.entries.map(entry => entry.id), ids);
});
