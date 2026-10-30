const test = require('node:test');
const assert = require('node:assert/strict');
const { createPushDispatchHandler } = require('../supabase/functions/_shared/dispatchHandler.ts');
const uuid = '00000000-0000-4000-8000-000000000001';
const appKey = 'a'.repeat(24), masterSecret = 'b'.repeat(24);
const token = `v1.1793366400.${uuid}.${'c'.repeat(64)}`;
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
const request = (action = 'validate-provider', credential = token) => new Request('https://worker.example', {
  method: 'POST', headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
});
function fixture(overrides = {}) {
  const calls = [], logs = [];
  const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'private-service-key',
    // Legacy complete environment must not bypass HMAC authorization in the database.
    JPUSH_DELIVERY_MODE: 'production', JPUSH_APP_KEY: appKey, JPUSH_MASTER_SECRET: masterSecret, PUSH_DISPATCH_SECRET: 'old-static-secret'.repeat(4) };
  const rpc = {
    authorize_push_dispatch: true,
    get_push_provider_credentials: { appKey, masterSecret },
    get_push_dispatch_configuration: null,
    ...overrides,
  };
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    if (url.startsWith(env.SUPABASE_URL)) {
      assert.equal(options.headers.Authorization, `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`);
      const name = url.split('/').pop(); const args = JSON.parse(options.body);
      if (!(name in rpc)) throw new Error('unexpected RPC');
      return response(typeof rpc[name] === 'function' ? await rpc[name](args) : rpc[name]);
    }
    if (url === 'https://api.jpush.cn/v3/push/cid?count=1') {
      assert.equal(options.headers.Authorization, `Basic ${btoa(`${appKey}:${masterSecret}`)}`);
      assert.ok(!options.method || options.method === 'GET');
      return response({ cidlist: [`${appKey}-${uuid}`] });
    }
    throw new Error('unexpected network destination');
  };
  const handler = createPushDispatchHandler(key => env[key], fetcher, { info: value => logs.push(value), error: value => logs.push(value) });
  return { handler, calls, logs, env, fetcher };
}

test('credential preflight uses only HMAC authorization, Vault credentials and CID GET, without claiming or sending', async () => {
  const f = fixture({ authorize_push_dispatch: args => { assert.deepEqual(args, { p_dispatch_secret: token, p_action: 'validate-provider' }); return true; } });
  const result = await f.handler(request());
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { valid: true, code: 'PROVIDER_CREDENTIALS_VALID', providerStatus: 200 });
  assert.deepEqual(f.calls.map(call => call.url.split('/').pop()), ['authorize_push_dispatch', 'get_push_provider_credentials', 'cid?count=1']);
  assert.equal(f.calls.some(call => call.url.endsWith('/push')), false);
  assert.deepEqual(f.logs, []);
});

test('legacy static credentials and rejected tokens cannot release provider configuration even with complete environment', async () => {
  const f = fixture({ authorize_push_dispatch: false });
  const legacy = await f.handler(request('dispatch', f.env.PUSH_DISPATCH_SECRET));
  assert.equal(legacy.status, 401); assert.equal(f.calls.length, 0);
  const rejected = await f.handler(request());
  assert.equal(rejected.status, 401);
  assert.deepEqual(f.calls.map(call => call.url.split('/').pop()), ['authorize_push_dispatch']);
});

test('consumed authorization cannot retry and missing mode never claims jobs', async () => {
  let consumed = false;
  const f = fixture({ authorize_push_dispatch: () => { if (consumed) return false; consumed = true; return true; } });
  const initial = await f.handler(request('dispatch'));
  assert.equal(initial.status, 503); assert.equal((await initial.json()).code, 'PUSH_NOT_CONFIGURED');
  assert.equal((await f.handler(request('dispatch'))).status, 401);
  assert.deepEqual(f.calls.map(call => call.url.split('/').pop()), ['authorize_push_dispatch', 'get_push_dispatch_configuration', 'authorize_push_dispatch']);
});

test('invalid action and caller-supplied job fields are rejected before consuming a token', async () => {
  const f = fixture();
  for (const body of ['not json', '{"action":"send-custom"}', '{"action":"dispatch","jobs":[]}', JSON.stringify({ action: 'x'.repeat(2000) })]) {
    const result = await f.handler(new Request('https://worker.example', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body }));
    assert.equal(result.status, 400);
  }
  assert.equal(f.calls.length, 0);
});

test('provider validation returns sanitized configuration failure and never CID, credentials or raw response', async () => {
  const f = fixture();
  const fetcher = async (url, options) => url.startsWith('https://api.jpush.cn')
    ? response({ error: { code: 1008, message: 'raw-provider-secret-content' } }, 401) : f.fetcher(url, options);
  const handler = createPushDispatchHandler(key => f.env[key], fetcher, { info() {}, error() {} });
  const result = await handler(request()); const body = await result.text();
  assert.equal(result.status, 503);
  assert.deepEqual(JSON.parse(body), { valid: false, code: 'PROVIDER_CONFIGURATION', providerStatus: 401 });
  for (const secret of [appKey, masterSecret, token, 'raw-provider-secret-content', 'cidlist']) assert.ok(!body.includes(secret));
  const unavailable = createPushDispatchHandler(key => f.env[key], async (url, options) => {
    if (url.startsWith('https://api.jpush.cn')) throw new Error('raw-network-secret');
    return f.fetcher(url, options);
  });
  const failure = await unavailable(request());
  assert.deepEqual(await failure.json(), { valid: false, code: 'PROVIDER_NETWORK' });
});

test('normal dispatch still claims authoritative jobs, persists CID before sending and acknowledges one acceptance', async () => {
  const job = { notificationId: uuid, claimToken: uuid, installationId: uuid, dormId: uuid, taskId: uuid, pollId: uuid,
    registrationId: 'RID_TEST_123', bindingEpoch: 1, kind: 'POLL_STARTED', title: 'private task title', expiresAt: new Date(Date.now() + 60000).toISOString() };
  let persisted = false, sent = 0, acknowledged = 0;
  const f = fixture({
    get_push_dispatch_configuration: { mode: 'production', appKey, masterSecret, testRegistrationIds: [] },
    claim_push_notifications: [job], validate_push_claim: true,
    persist_push_request: args => { persisted = true; return args.p_request; },
    finish_push_notification: args => { acknowledged++; assert.equal(args.p_result, 'accepted'); assert.equal(args.p_provider_message_id, '12345678901234567890'); return true; },
  });
  const fetcher = async (url, options) => {
    if (url === 'https://api.jpush.cn/v3/push') {
      assert.equal(persisted, true); sent++;
      assert.equal(JSON.stringify(JSON.parse(options.body)).includes(job.title), false);
      return new Response('{"msg_id":12345678901234567890}', { status: 200 });
    }
    return f.fetcher(url, options);
  };
  const result = await createPushDispatchHandler(key => f.env[key], fetcher, { info() {}, error() {} })(request('dispatch'));
  assert.equal(result.status, 200); assert.equal(sent, 1); assert.equal(acknowledged, 1);
  assert.deepEqual(await result.json(), { claimed: 1, accepted: 1, retry: 0, rejected: 0, held: 0, stale: 0, errors: 0 });
});
