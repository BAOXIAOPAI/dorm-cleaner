const test = require('node:test');
const assert = require('node:assert/strict');

// 用可编程的假 XMLHttpRequest 驱动 createXhrFetch，避免依赖真实网络。
class FakeXHR {
  constructor() {
    this.headers = {};
    this.status = 0;
    this.statusText = '';
    this.responseText = '';
    this.rawHeaders = '';
    this.timeout = 0;
    this.aborted = false;
    FakeXHR.instances.push(this);
  }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(key, value) { this.headers[key] = value; }
  getAllResponseHeaders() { return this.rawHeaders; }
  send(body) { this.body = body; }
  abort() { this.aborted = true; this.onabort?.(); }
}
FakeXHR.instances = [];

global.XMLHttpRequest = FakeXHR;
const { createXhrFetch, xhrFetchErrorCode, XhrFetchError } = require('../src/api/xhrFetch.ts');

const respond = (xhr, { status = 200, statusText = 'OK', body = '{}', headers = '' } = {}) => {
  xhr.status = status; xhr.statusText = statusText; xhr.responseText = body; xhr.rawHeaders = headers;
  xhr.onload();
};

test('xhr fetch resolves with status, headers and body', async () => {
  FakeXHR.instances.length = 0;
  const fetchImpl = createXhrFetch({ timeoutMs: 5000 });
  const pending = fetchImpl('https://example.invalid/rest/v1/members', {
    method: 'POST', headers: { apikey: 'public-key', 'Content-Type': 'application/json' }, body: '{"a":1}',
  });
  const xhr = FakeXHR.instances[0];
  assert.equal(xhr.method, 'POST');
  assert.equal(xhr.url, 'https://example.invalid/rest/v1/members');
  assert.equal(xhr.headers.apikey, 'public-key');
  // SimpleHeaders 统一小写键名，避免大小写不一致导致的重复头。
  assert.equal(xhr.headers['content-type'], 'application/json');
  assert.equal(xhr.body, '{"a":1}');
  assert.equal(xhr.timeout, 5000);
  respond(xhr, { body: '{"id":"dorm-a"}', headers: 'content-type: application/json\r\nx-request-id: abc' });
  const response = await pending;
  assert.equal(response.status, 200);
  assert.equal(response.ok, true);
  assert.equal(response.headers.get('content-type'), 'application/json');
  assert.equal(response.headers.get('x-request-id'), 'abc');
  assert.deepEqual(await response.json(), { id: 'dorm-a' });
});

test('non-2xx responses resolve rather than reject so callers can read server errors', async () => {
  FakeXHR.instances.length = 0;
  const fetchImpl = createXhrFetch();
  const pending = fetchImpl('https://example.invalid/auth/v1/settings');
  respond(FakeXHR.instances[0], { status: 401, statusText: 'Unauthorized', body: '{"message":"denied"}' });
  const response = await pending;
  assert.equal(response.status, 401);
  assert.equal(response.ok, false);
  assert.deepEqual(await response.json(), { message: 'denied' });
});

test('network, timeout and abort failures are distinguishable without leaking request data', async () => {
  const cases = [
    ['onerror', 'NETWORK', 'NETWORK'],
    ['ontimeout', 'TIMEOUT', 'TIMEOUT'],
    ['onabort', 'ABORT', 'ABORTED'],
  ];
  for (const [handler, stage, code] of cases) {
    FakeXHR.instances.length = 0;
    const fetchImpl = createXhrFetch();
    const pending = fetchImpl('https://example.invalid/secret-path?token=abc', { headers: { apikey: 'secret-key' } });
    FakeXHR.instances[0][handler]();
    await assert.rejects(pending, error => {
      assert.ok(error instanceof XhrFetchError);
      assert.equal(error.stage, stage);
      assert.equal(xhrFetchErrorCode(error), code);
      const serialized = `${error.message}${JSON.stringify(error)}`;
      assert.ok(!serialized.includes('secret-key'));
      assert.ok(!serialized.includes('token=abc'));
      return true;
    });
  }
});

test('abort signal cancels an in-flight request', async () => {
  FakeXHR.instances.length = 0;
  const fetchImpl = createXhrFetch();
  const controller = new AbortController();
  const pending = fetchImpl('https://example.invalid/slow', { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, error => xhrFetchErrorCode(error) === 'ABORTED');
  assert.equal(FakeXHR.instances[0].aborted, true);
});

test('an already-aborted signal rejects without sending', async () => {
  FakeXHR.instances.length = 0;
  const fetchImpl = createXhrFetch();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(fetchImpl('https://example.invalid/never', { signal: controller.signal }), error => error.stage === 'ABORT');
});

test('invalid JSON surfaces as a parse failure with the HTTP status preserved', async () => {
  FakeXHR.instances.length = 0;
  const fetchImpl = createXhrFetch();
  const pending = fetchImpl('https://example.invalid/broken');
  respond(FakeXHR.instances[0], { status: 200, body: '<html>not json</html>' });
  const response = await pending;
  await assert.rejects(response.json(), error => error.stage === 'PARSE' && error.status === 200);
});

test('missing XMLHttpRequest yields null so callers can fall back to global fetch', () => {
  const saved = global.XMLHttpRequest;
  delete global.XMLHttpRequest;
  try {
    assert.equal(createXhrFetch(), null);
  } finally {
    global.XMLHttpRequest = saved;
  }
});
