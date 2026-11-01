const test = require('node:test');
const assert = require('node:assert/strict');
const { CloudBaseHttpClient, CloudBaseHttpError } = require('../src/api/cloudbaseHttpCore.ts');
const { runCloudBaseVerification } = require('../src/api/cloudbaseVerification.ts');
const envId = 'susu-example-project';
const deviceId = '00000000-0000-4000-8000-000000000001';
const token = (n = 1, sub = 'real-anonymous-sub') => ({ access_token: `private-token-${n}`,
  refresh_token: `private-refresh-${n}`, sub, expires_in: 7200 });
const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
function setup(handler, shared = new Map()) {
  const calls = []; let now = 1000000;
  const storage = { getItem: async k => shared.get(k) ?? null, setItem: async (k, v) => { shared.set(k, v); } };
  const options = { envId, publishableKey: 'public-only', storage, randomUUID: () => deviceId, now: () => now, timeoutMs: 100,
    fetch: async (url, init) => { const call = { path: new URL(url).pathname, init, body: JSON.parse(init.body) }; calls.push(call); return handler(call, calls.length); } };
  const client = new CloudBaseHttpClient(options);
  return { client, options, calls, storage, shared, advance: n => { now += n; } };
}
const code = expected => error => error instanceof CloudBaseHttpError && error.code === expected;
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

test('CloudBase shares anonymous login and preserves a random device ID across restart and local exit', async () => {
  const gate = deferred();
  const s = setup(async call => call.path.includes('anonymously') ? (await gate.promise, response(token())) : response({ ok: true }));
  const a = s.client.ensureSession(); const b = s.client.ensureSession();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.calls.length, 1); gate.resolve();
  assert.equal((await a).subject, (await b).subject);
  const restarted = new CloudBaseHttpClient(s.options);
  await restarted.ensureSession(); assert.equal(s.calls.length, 1);
  await restarted.logout(); await restarted.ensureSession(); assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].init.headers['x-device-id'], deviceId);
  assert.ok([...s.shared.keys()].every(k => k.includes(envId) && !k.includes('dorm_cleaner')));
});

test('CloudBase coalesces rotating refresh tokens; expired sessions never silently create another user', async () => {
  let n = 0;
  const s = setup(async call => response(token(++n)));
  await s.client.ensureSession(); s.advance(7200000);
  const sessions = await Promise.all(Array.from({ length: 8 }, () => s.client.ensureSession()));
  assert.equal(s.calls.length, 2); assert.equal(s.calls[1].body.refresh_token, 'private-refresh-1');
  assert.ok(sessions.every(v => v.accessToken === 'private-token-2'));
  assert.equal(s.calls.filter(c => c.path.includes('anonymously')).length, 1);
});

test('CloudBase rejects subject changes on refresh and retains the original persisted session', async () => {
  const s = setup(async (_call, n) => response(n === 1 ? token() : token(2, 'different-subject')));
  await s.client.ensureSession(); const before = s.shared.get(s.client.storageKey);
  await assert.rejects(s.client.ensureSession(true), code('INVALID_RESPONSE'));
  assert.equal(s.shared.get(s.client.storageKey), before);
});

test('CloudBase corrupt or unreadable storage is preserved without login or automatic reset', async () => {
  const s = setup(async () => { throw new Error('must not call'); });
  s.shared.set(s.client.storageKey, '{unparseable-private-content');
  await assert.rejects(s.client.ensureSession(), code('STORAGE'));
  assert.equal(s.shared.get(s.client.storageKey), '{unparseable-private-content'); assert.equal(s.calls.length, 0);
  s.storage.getItem = async () => { throw new Error('disk failed'); };
  await assert.rejects(new CloudBaseHttpClient(s.options).ensureSession(), code('STORAGE'));
  assert.equal(s.calls.length, 0);
});

test('CloudBase refuses first login if installation ID cannot be saved', async () => {
  const s = setup(async () => response(token()));
  s.storage.setItem = async () => { throw new Error('disk full'); };
  await assert.rejects(s.client.ensureSession(), code('STORAGE')); assert.equal(s.calls.length, 0);
});

test('CloudBase logout invalidates an in-flight login and cannot be overwritten by its late response', async () => {
  const gate = deferred(); const s = setup(async () => { await gate.promise; return response(token()); });
  const login = s.client.ensureSession(); const rejected = assert.rejects(login, code('CANCELLED'));
  await new Promise(resolve => setImmediate(resolve)); await s.client.logout(); gate.resolve(); await rejected;
  assert.equal(JSON.parse(s.shared.get(s.client.storageKey)).session, null);
});

test('CloudBase logout serializes after an in-flight session write', async () => {
  const s = setup(async () => response(token())); const gate = deferred(); const started = deferred();
  const original = s.storage.setItem;
  s.storage.setItem = async (k, v) => { if (JSON.parse(v).session) { started.resolve(); await gate.promise; } await original(k, v); };
  const login = s.client.ensureSession(); const rejected = assert.rejects(login, code('CANCELLED'));
  await started.promise; const logout = s.client.logout(); gate.resolve(); await Promise.all([rejected, logout]);
  assert.equal(JSON.parse(s.shared.get(s.client.storageKey)).session, null);
});

test('CloudBase replays an unauthorized explicit read only once after a single refresh', async () => {
  let tokens = 0; let reads = 0;
  const s = setup(async c => c.path.includes('/auth/') ? response(token(++tokens))
    : response(++reads === 1 ? { code: 'TOKEN_EXPIRED' } : { ok: true }, reads === 1 ? 401 : 200));
  assert.deepEqual(await s.client.rpc('read_test', {}, { readOnly: true }), { ok: true });
  assert.equal(tokens, 2); assert.equal(reads, 2);
});

test('CloudBase permission 401 does not refresh or retry; writes never replay on 401 or timeout', async () => {
  for (const readOnly of [true, false]) {
    const s = setup(async c => c.path.includes('/auth/') ? response(token()) : response({ code: 'DATABASE_42501', message: 'secret content' }, 401));
    await assert.rejects(s.client.rpc('probe_test', {}, { readOnly }), error => code('PERMISSION')(error) && !error.message.includes('secret'));
    assert.equal(s.calls.length, 2);
  }
  const s = setup(async c => c.path.includes('/auth/') ? response(token()) : response({}, 401));
  await assert.rejects(s.client.rpc('write_test', {}), code('HTTP401')); assert.equal(s.calls.length, 2);
});

test('CloudBase hung network requests time out with no retries and redact raw failures', async () => {
  const s = setup(() => new Promise(() => {})); s.options.timeoutMs = 5;
  const client = new CloudBaseHttpClient(s.options);
  await assert.rejects(client.ensureSession(), code('TIMEOUT')); assert.equal(s.calls.length, 1);
  const broken = setup(async () => { throw new Error('Authorization: Bearer secret pin=649273'); });
  await assert.rejects(broken.client.ensureSession(), error => code('NETWORK')(error) && !/secret|649273/.test(error.message));
});

test('CloudBase repeated authorization failures stop after one read replay', async () => {
  const s = setup(async c => c.path.includes('/auth/') ? response(token()) : response({}, 401));
  await assert.rejects(s.client.rpc('read_test', {}, { readOnly: true }), code('HTTP401'));
  assert.equal(s.calls.length, 4);
});

test('CloudBase timeout also covers a response body that never arrives', async () => {
  const s = setup(async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) }));
  s.options.timeoutMs = 5;
  await assert.rejects(new CloudBaseHttpClient(s.options).ensureSession(), code('TIMEOUT'));
});
test('CloudBase void RPC 204 is successful without parsing a nonexistent JSON body', async () => {
  const s = setup(async call => call.path.includes('/auth/') ? response(token()) : {
    ok: true, status: 204, json: async () => { throw new Error('must not parse'); },
  });
  assert.equal(await s.client.rpc('logout_member_session', {}), null);
});

test('CloudBase keeps native XHR timeout classification and honors rate-limit waiting without server text', async () => {
  const timeout = setup(async () => { throw Object.assign(new Error('private native failure'), { stage: 'TIMEOUT' }); });
  await assert.rejects(timeout.client.ensureSession(), code('TIMEOUT'));
  const limited = setup(async () => ({ ...response({ message: 'private server content' }, 429), headers: { get: () => '120' } }));
  await assert.rejects(limited.client.ensureSession(), error => code('HTTP429')(error) && error.retryAfterMs === 120000 && !error.message.includes('private'));
  const storage = new Map(); const s = setup(async () => response(token()), storage);
  const business = new CloudBaseHttpClient({ ...s.options, storageNamespace: 'cloudbase_business' });
  await Promise.all([business.ensureSession(), s.client.ensureSession()]);
  assert.notEqual(business.storageKey, s.client.storageKey); assert.equal(storage.size, 2);
});
test('expired refresh credentials recover only on explicit login with the same installation identity', async () => {
  let n=0;
  const s=setup(async call=>call.path.endsWith('/token')?response({},400):response(token(++n)));
  await s.client.ensureSession();s.advance(7200000);
  await assert.rejects(s.client.ensureSession(),code('HTTP400'));
  const recovered=await s.client.recoverSession();assert.equal(recovered.subject,'real-anonymous-sub');
  assert.equal(s.calls.filter(c=>c.path.includes('anonymously')).length,2);
  assert.ok(s.calls.every(c=>c.init.headers['x-device-id']===deviceId));
});

test('verification reports contain only step data; repeat runs confirm probe continuity and stop in background', async () => {
  const probe = { probeId: deviceId, phase: 'synthetic-only', role: 'anon' };
  const s = setup(async c => response(c.path.includes('/auth/') ? token() : c.path.includes('session_info')
    ? { hasSubject: true, publicSubject: false, role: 'anon', anonymous: true, environmentMatches: true, expPresent: true }
    : probe));
  const run = () => runCloudBaseVerification({ client: s.client, storage: s.storage, network: 'mobile', platform: 'android' });
  const first = await run(); assert.equal(first.passed, true); assert.equal(first.restoredPreviousProbe, null);
  const next = await run(); assert.equal(next.restoredPreviousProbe, true);
  assert.doesNotMatch(JSON.stringify(next), /private-token|private-refresh|real-anonymous-sub|649273|probeId/);
  const before = s.calls.length;
  const stopped = await runCloudBaseVerification({ client: s.client, storage: s.storage, network: 'campus', platform: 'android', shouldContinue: () => false });
  assert.equal(stopped.passed, false); assert.equal(stopped.steps[0].code, 'CANCELLED'); assert.equal(s.calls.length, before);
});
