const test = require('node:test');
const assert = require('node:assert/strict');
const { DiagnosticJournal, diagnosticReportText, diagnosticCode, diagnosticFrames, installDiagnosticHandlers } = require('../src/utils/diagnosticsCore.ts');
const { AuthRetryableFetchError } = require('@supabase/supabase-js');
const runtime = { appVersion: '0.3.4', buildVersion: '7', platform: 'android', osVersion: '14' };
const start = Date.parse('2026-10-30T00:00:00.000Z');
function setup(options = {}) {
  const state = { data: new Map(), writes: [], failRead: false, failWrite: false, now: start, sequence: 0 };
  const storage = {
    async getItem(key) { if (state.failRead) throw new Error('disk failed with PIN=654321'); return state.data.get(key) ?? null; },
    async setItem(key, value) { if (state.failWrite) throw new Error('disk failed with token=secret'); state.data.set(key, value); state.writes.push({ key, value }); },
  };
  const journal = new DiagnosticJournal(storage, options.runtime || runtime, () => state.now, () => (++state.sequence).toString(16).padStart(32, '0'));
  return { state, journal, storage };
}

test('diagnostics never serializes messages, credentials, names, URLs, function names or arbitrary context', async () => {
  const { journal } = setup();
  const error = new TypeError('张三 PIN=654321 邀请码=ABCDEF Bearer eyJhbGciOiJIUzI1NiJ9.private.signature');
  error.code = 'ABCDEF';
  error.request = { body: 'password=secret', Authorization: 'Bearer private-token' };
  error.stack = [
    'TypeError: 张三 PIN=654321 /App.tsx:654321:1',
    '    at 张三 (https://service.invalid/src/HeaderBar.tsx?pin=654321&invite=ABCDEF&token=private-token:42:5)',
    '    at privateBearer (/Users/张三/secret/supabaseDataProvider.ts:77:2)',
    '    at root (/Users/张三/Untrusted_secret.ts:1:2)',
    'anonymous@index.android.bundle:1:500',
  ].join('\n');
  await journal.record('auth', error);
  const snapshot = await journal.snapshot();
  const text = diagnosticReportText({ ...snapshot.report, token: 'private-token', memberName: '张三', request: error.request });
  const parsed = JSON.parse(text);
  assert.equal(parsed.entries[0].code, 'TYPE_ERROR');
  assert.deepEqual(parsed.entries[0].frames, [
    { file: 'HeaderBar.tsx', line: 42, column: 5 },
    { file: 'supabaseDataProvider.ts', line: 77, column: 2 },
    { file: 'index.android.bundle', line: 1, column: 500 },
  ]);
  for (const secret of ['张三', '654321', 'ABCDEF', 'private-token', 'password', 'eyJhbGci', 'service.invalid', '/Users/', 'privateBearer', 'Untrusted_secret', 'memberName']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(Object.keys(parsed).sort(), ['schemaVersion', 'appVersion', 'buildVersion', 'platform', 'osVersion', 'generatedAt', 'entries'].sort());
});

test('only known error codes and source coordinates are retained', () => {
  assert.equal(diagnosticCode({ code: '42501', message: 'anything' }), '42501');
  assert.equal(diagnosticCode({ code: 'arbitrary', status: 503 }), 'HTTP503');
  assert.equal(diagnosticCode({ code: '654321', name: 'AbortError' }), 'ABORTED');
  assert.equal(diagnosticCode({ code: '654321' }, 'NETWORK'), 'NETWORK');
  assert.equal(diagnosticCode('PIN=654321', 'PIN=654321'), 'UNKNOWN');
  assert.deepEqual(diagnosticFrames({ stack: 'Error: at App.tsx:1:2\n    at func (/tmp/secret/App.tsx:0:2)\n    at func (/tmp/secret/App.tsx:1:0)' }), []);
  assert.equal(diagnosticFrames({ stack: Array.from({ length: 30 }, (_, i) => ` at App.tsx:${i + 1}:2`).join('\n') }).length, 8);
});

test('only Auth fetch failures without a response become NETWORK; HTTP and unknown errors remain distinct', () => {
  assert.equal(diagnosticCode(new AuthRetryableFetchError('Network request failed with private-token', 0)), 'NETWORK');
  for (const status of [500, 502, 503, 504]) {
    assert.equal(diagnosticCode(new AuthRetryableFetchError('server failure', status)), `HTTP${status}`);
  }
  for (const error of [{ status: 0 }, { name: 'AuthUnknownError', status: 0 }, { name: 'AuthRetryableFetchError' }, { name: 'AuthRetryableFetchError', status: '0' }]) {
    assert.equal(diagnosticCode(error), 'UNKNOWN');
  }
  assert.equal(diagnosticCode(new TypeError('arbitrary application error')), 'TYPE_ERROR');
});

test('malicious error getters cannot break application error handling', async () => {
  const { journal } = setup();
  const error = {};
  for (const key of ['name', 'code', 'status', 'stack', 'message']) Object.defineProperty(error, key, { get() { throw new Error('getter private contents'); } });
  assert.equal(await journal.record('runtime', error), true);
  const result = (await journal.snapshot()).report.entries[0];
  assert.equal(result.code, 'UNKNOWN'); assert.deepEqual(result.frames, []);
});

test('concurrent records stay bounded and retain the most recent 100 without duplicates', async () => {
  const { journal, state } = setup();
  await Promise.all(Array.from({ length: 150 }, () => journal.record('sync', { code: 'NETWORK' })));
  const entries = (await journal.snapshot()).report.entries;
  assert.equal(entries.length, 100);
  assert.equal(new Set(entries.map(e => e.id)).size, 100);
  assert.deepEqual(entries.map(e => parseInt(e.id, 16)), Array.from({ length: 100 }, (_, i) => i + 51));
  const persisted = JSON.parse([...state.data.values()][0]); assert.equal(persisted.entries.length, 100);
});

test('write failure keeps sanitized RAM records and a later successful write recovers them', async () => {
  const { journal, state } = setup();
  await journal.record('task', { code: '42501' });
  state.failWrite = true;
  assert.equal(await journal.record('storage', { code: 'STORAGE', message: 'raw disk contents' }), false);
  let snapshot = await journal.snapshot();
  assert.equal(snapshot.storageAvailable, false); assert.equal(snapshot.report.entries.length, 2);
  assert.equal(JSON.parse([...state.data.values()][0]).entries.length, 1);
  state.failWrite = false;
  await journal.record('runtime');
  snapshot = await journal.snapshot();
  assert.equal(snapshot.storageAvailable, true); assert.equal(snapshot.report.entries.length, 3);
  assert.equal(JSON.parse([...state.data.values()][0]).entries.length, 3);
  assert.ok(!diagnosticReportText(snapshot.report).includes('raw disk contents'));
});

test('corrupt diagnostic storage is never overwritten and safe session records can still be exported', async () => {
  const { journal, state } = setup();
  state.data.set('@susu_diagnostics_v1:device', '{ corrupt PIN=654321 token=private-token');
  const original = state.data.get('@susu_diagnostics_v1:device');
  assert.equal(await journal.record('storage', new Error('raw PIN=654321')), false);
  const snapshot = await journal.snapshot();
  assert.equal(snapshot.storageAvailable, false); assert.equal(snapshot.report.entries.length, 1);
  assert.equal(state.data.get('@susu_diagnostics_v1:device'), original); assert.equal(state.writes.length, 0);
  assert.ok(!diagnosticReportText(snapshot.report).includes('654321'));
});

test('identity changes isolate pending writes, exports and snapshot validity', async () => {
  const { journal, state } = setup();
  journal.setScope('cloud:dorm-a:member-a');
  const first = journal.record('poll', { code: '42501' });
  const aSnapshot = journal.snapshot();
  journal.setScope('cloud:dorm-b:member-b');
  await journal.record('task', { code: 'P0001' });
  await first;
  const before = await aSnapshot;
  assert.equal(before.report.entries.length, 1); assert.equal(before.report.entries[0].category, 'poll');
  assert.equal(journal.isCurrent(before), false);
  const after = await journal.snapshot();
  assert.equal(after.report.entries.length, 1); assert.equal(after.report.entries[0].category, 'task');
  assert.equal(journal.isCurrent(after), true);
  const exported = diagnosticReportText(after.report);
  for (const privateValue of ['dorm-a', 'dorm-b', 'member-a', 'member-b', 'cloud:']) assert.ok(!exported.includes(privateValue));
  journal.setScope('device'); assert.equal((await journal.snapshot()).report.entries.length, 0);
  assert.equal(state.data.size, 2);
});

test('14 day retention only removes expired diagnostics and never touches business keys', async () => {
  const { journal, state } = setup();
  state.data.set('@dorm_cleaner_mock_db', 'business records');
  state.data.set('@dorm_cleaner_session', 'session data');
  await journal.record('runtime');
  state.now += 15 * 24 * 60 * 60 * 1000;
  assert.equal((await journal.snapshot()).report.entries.length, 0);
  await journal.record('notification', undefined, { code: 'PERMISSION', level: 'warn' });
  assert.equal((await journal.snapshot()).report.entries.length, 1);
  assert.equal(state.data.get('@dorm_cleaner_mock_db'), 'business records');
  assert.equal(state.data.get('@dorm_cleaner_session'), 'session data');
});

test('an in-flight operation logs against its captured identity after a later identity switch', async () => {
  const { journal } = setup();
  journal.setScope('cloud:dorm-a:member-a'); const record = journal.bindRecorder();
  journal.setScope('cloud:dorm-b:member-b');
  await record('upload', { code: 'NETWORK' });
  assert.equal((await journal.snapshot()).report.entries.length, 0);
  journal.setScope('cloud:dorm-a:member-a');
  assert.equal((await journal.snapshot()).report.entries[0].category, 'upload');
});

test('old captured runtime version survives app upgrade and report mutation cannot alter stored logs', async () => {
  const { journal, state, storage } = setup();
  await journal.record('runtime', undefined, { fatal: true });
  const upgraded = new DiagnosticJournal(storage, { ...runtime, appVersion: '0.3.5', buildVersion: '8' }, () => state.now);
  const first = await upgraded.snapshot();
  assert.equal(first.report.appVersion, '0.3.5'); assert.equal(first.report.entries[0].appVersion, '0.3.4');
  assert.equal(first.report.entries[0].buildVersion, '7'); assert.equal(first.report.entries[0].fatal, true);
  first.report.entries[0].code = 'PIN=654321'; first.report.entries.length = 0;
  const second = await upgraded.snapshot(); assert.equal(second.report.entries.length, 1); assert.equal(second.report.entries[0].code, 'UNKNOWN');
});

test('unsupported storage schema and unsafe saved fields cannot leak into exported reports', async () => {
  const { journal, state } = setup();
  await journal.record('runtime');
  const key = '@susu_diagnostics_v1:device'; const saved = JSON.parse(state.data.get(key));
  saved.entries[0].message = 'private-name'; saved.entries[0].context = { pin: '654321' };
  state.data.set(key, JSON.stringify(saved));
  assert.ok(!diagnosticReportText((await journal.snapshot()).report).includes('private-name'));
  saved.schemaVersion = 999; const raw = JSON.stringify(saved); state.data.set(key, raw);
  assert.equal(await journal.record('runtime'), false);
  assert.equal(state.data.get(key), raw);
});

test('global capture preserves native error behavior and cleans up only its own handler', () => {
  const seen = []; const forwarded = [];
  const original = (error, fatal) => forwarded.push({ error, fatal }); let current = original;
  const utils = { getGlobalHandler: () => current, setGlobalHandler: h => { current = h; } };
  const listeners = new Map(); let removes = 0;
  const browser = { addEventListener: (event, h) => listeners.set(event, h), removeEventListener: (event, h) => { assert.equal(listeners.get(event), h); removes++; } };
  const cleanup = installDiagnosticHandlers(utils, browser, (error, fatal) => { seen.push({ error, fatal }); });
  const error = new Error('private');
  current(error, true); listeners.get('error')({ error }); listeners.get('unhandledrejection')({ reason: error });
  assert.deepEqual(forwarded, [{ error, fatal: true }]);
  assert.deepEqual(seen.map(e => e.fatal), [true, false, false]);
  const otherSdk = () => {}; current = otherSdk; cleanup(); cleanup();
  assert.equal(current, otherSdk); assert.equal(removes, 2);
  const cleanup2 = installDiagnosticHandlers(utils, undefined, () => { throw new Error('reporter failed'); });
  assert.doesNotThrow(() => current(error, true)); cleanup2(); assert.equal(current, otherSdk);
});
