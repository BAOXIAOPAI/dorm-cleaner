const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const load = Module._load;
let client;
Module._load = function (name, parent, main) {
  if (name === './supabaseClient' && parent?.filename.endsWith('/src/api/supabaseDataProvider.ts')) {
    return { getSupabaseClient: () => client };
  }
  return load.call(this, name, parent, main);
};
const { SupabaseDataProvider } = require('../src/api/supabaseDataProvider.ts');
Module._load = load;
const { DiagnosticJournal, diagnosticReportText } = require('../src/utils/diagnosticsCore.ts');
const provider = new SupabaseDataProvider();

test('cloud RPC keeps known database error codes without copying private response fields', async () => {
  client = { rpc: async () => ({ data: null, error: {
    message: 'task validation failed with PIN=654321', code: '42501',
    details: 'private-token-and-business-record', hint: 'internal response',
  } }) };
  await assert.rejects(provider.getDormDetails('dorm-a'), error => {
    assert.equal(error.message, 'task validation failed with PIN=654321');
    assert.equal(error.code, '42501');
    assert.equal(error.details, undefined); assert.equal(error.hint, undefined);
    assert.deepEqual(Object.keys(error), ['code']); return true;
  });
});

test('cloud auth and member-restore errors retain allow-listed HTTP and database codes', async () => {
  client = { auth: { getSession: async () => ({ data: { session: null }, error: { message: 'session unavailable', status: 401, code: 'session_not_found' } }) } };
  await assert.rejects(provider.joinOrCreateDorm({ dormCode: 'x', memberName: 'x', pinCode: '1234', isCreating: false }), error => error.code === 'HTTP401');
  client.auth.getSession = async () => ({ data: { session: null }, error: null });
  client.auth.signInAnonymously = async () => ({ error: { message: 'rate limit', status: 429, code: 'over_request_rate_limit' } });
  await assert.rejects(provider.joinOrCreateDorm({ dormCode: 'x', memberName: 'x', pinCode: '1234', isCreating: false }), error => error.code === 'HTTP429' && error.message.startsWith('无法建立云端登录'));
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: { message: 'permission denied', code: '42501' } }) };
  client.auth.getSession = async () => ({ data: { session: { user: { id: 'auth-a' } } }, error: null });
  client.from = () => query;
  await assert.rejects(provider.restoreSession({ dormId: 'dorm-a', memberId: 'member-a' }), error => error.code === '42501');
  client.auth.signOut = async () => ({ error: { message: 'service unavailable', status: 503 } });
  await assert.rejects(provider.logout(), error => error.code === 'HTTP503');
});

test('missing RPC data is distinguishable from an unrecognised server error code', async () => {
  client = { rpc: async () => ({ data: null, error: null }) };
  await assert.rejects(provider.getDormDetails('dorm-a'), error => error.code === 'INVALID_RESPONSE');
  client.rpc = async () => ({ data: null, error: { message: 'request failed', code: 'private-token-654321' } });
  await assert.rejects(provider.getDormDetails('dorm-a'), error => error.code === 'UNKNOWN' && !JSON.stringify(error).includes('private-token'));
});

test('anonymous Auth network failure reaches diagnostics and shows a fixed reason without raw response text', async () => {
  const { AuthRetryableFetchError } = require('@supabase/supabase-js');
  const values = new Map();
  const journal = new DiagnosticJournal({ getItem: async key => values.get(key) ?? null, setItem: async (key, value) => { values.set(key, value); } }, { appVersion: '0.3.4', buildVersion: '7', platform: 'android' });
  let rpcCalls = 0;
  client = { auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    signInAnonymously: async () => ({ error: new AuthRetryableFetchError('PIN=654321 Bearer private-token https://private.invalid', 0) }),
  }, rpc: async () => { rpcCalls++; } };
  let failure;
  await assert.rejects(provider.joinOrCreateDorm({ dormCode: 'private-code', memberName: 'private-name', pinCode: '654321', isCreating: true }), error => {
    failure = error;
    assert.equal(error.code, 'NETWORK');
    assert.match(error.message, /当前网络未能连接云端登录服务/);
    return true;
  });
  await journal.record('auth', failure);
  const exported = diagnosticReportText((await journal.snapshot()).report);
  assert.equal(JSON.parse(exported).entries[0].code, 'NETWORK');
  for (const secret of ['654321', 'private-token', 'private.invalid', 'private-code', 'private-name']) {
    assert.ok(!failure.message.includes(secret)); assert.ok(!exported.includes(secret));
  }
  assert.equal(rpcCalls, 0);
});

test('preserved cloud codes reach diagnostic reports while server messages and credentials do not', async () => {
  const values = new Map();
  const journal = new DiagnosticJournal({ getItem: async key => values.get(key) ?? null, setItem: async (key, value) => { values.set(key, value); } }, { appVersion: '0.3.4', platform: 'android' });
  client = { rpc: async () => ({ data: null, error: { message: 'PIN=654321 credential=private-token', code: '23505', details: 'full business record' } }) };
  try { await provider.getDormDetails('dorm-a'); }
  catch (error) { await journal.record('sync', error); }
  const text = diagnosticReportText((await journal.snapshot()).report);
  assert.equal(JSON.parse(text).entries[0].code, '23505');
  for (const secret of ['654321', 'private-token', 'credential', 'full business record']) assert.ok(!text.includes(secret));
});
