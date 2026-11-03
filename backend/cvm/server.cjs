const http = require('node:http');
const { randomBytes, createHash } = require('node:crypto');
const { isIP } = require('node:net');
const { clientRpc, rpcQuery, transaction } = require('./rpc.cjs');

const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (status, code) => Object.assign(new Error(code), { status, code });
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);

// Bounded memory, no forwarded-IP trust. Initial deployment is loopback/SSH only.
function limiter() {
  const buckets = new Map();
  return (key, max, windowMs) => {
    const now = Date.now();
    for (const [k, b] of buckets) if (b.until <= now) buckets.delete(k);
    let bucket = buckets.get(key);
    if (!bucket) {
      if (buckets.size >= 2048) throw fail(429, 'RATE_LIMITED');
      buckets.set(key, bucket = { count: 0, until: now + windowMs });
    }
    if (++bucket.count > max) throw fail(429, 'RATE_LIMITED');
  };
}
async function jsonBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw fail(415, 'JSON_REQUIRED');
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw fail(413, 'BODY_TOO_LARGE');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw fail(400, 'INVALID_JSON'); }
  if (!isObject(body)) throw fail(400, 'INVALID_JSON');
  return body;
}
function publicError(error) {
  if (error.status && ['INVALID_RPC','INVALID_ARGS','JSON_REQUIRED','BODY_TOO_LARGE','INVALID_JSON','UNAUTHORIZED','RATE_LIMITED','NOT_FOUND'].includes(error.code)) {
    return { status: error.status, code: error.code };
  }
  const codes = { '42501': [403, 'PERMISSION'], '22P02': [400, 'INVALID_ARGS'], '22023': [400, 'INVALID_ARGS'],
    '23502': [400, 'INVALID_ARGS'], '23514': [400, 'INVALID_ARGS'], '54000': [429, 'RATE_LIMITED'],
    'P0001': [409, 'P0001'], '23505': [409, 'CONFLICT'], '57014': [503, 'TIMEOUT'], '55P03': [503, 'BUSY'], '40P01': [503, 'BUSY'] };
  const [status, code] = codes[error.code] || [503, 'UNAVAILABLE'];
  return { status, code };
}
function createServer(pool, options = {}) {
  const limit = limiter();
  const server = http.createServer({ requestTimeout: 15000, headersTimeout: 10000, maxHeaderSize: 8192 }, async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(status === 429 ? { 'Retry-After': '60' } : {}) });
      res.end(JSON.stringify(value));
    };
    try {
      const forwarded = req.headers['x-susu-client-ip'];
      const ip = options.trustLocalProxy && req.socket.remoteAddress === '127.0.0.1'
        && typeof forwarded === 'string' && isIP(forwarded) ? forwarded : req.socket.remoteAddress;
      limit(`ip:${ip}`, options.requestsPerMinute || 300, 60000);
      if (req.method === 'GET' && req.url === '/healthz') {
        await pool.query('SELECT 1'); send(200, { ok: true }); return;
      }
      if (req.method !== 'POST') throw fail(404, 'NOT_FOUND');
      const body = await jsonBody(req);
      if (req.url === '/v1/session') {
        if (Object.keys(body).length) throw fail(400, 'INVALID_ARGS');
        limit(`auth:${ip}`, options.sessionsPerHour || 20, 3600000);
        const token = randomBytes(32).toString('base64url');
        const result = await pool.query('SELECT cvm_auth.issue_session($1) AS session', [hash(token)]);
        send(201, { token, expiresAt: result.rows[0].session.expiresAt }); return;
      }
      const match = /^\/v1\/rpc\/([a-z_]+)$/.exec(req.url || '');
      if (!match && req.url !== '/v1/session/renew' && req.url !== '/v1/session/logout') throw fail(404, 'NOT_FOUND');
      // Validate names/arguments before acquiring a database connection.
      const query = match ? rpcQuery(clientRpc, match[1], body) : null;
      if (!match && Object.keys(body).length) throw fail(400, 'INVALID_ARGS');
      const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '')?.[1];
      if (!token) throw fail(401, 'UNAUTHORIZED');
      const tokenHash = hash(token);
      limit(`token:${tokenHash}`, 120, 60000);
      const result = await transaction(pool, async db => {
        const session = (await db.query('SELECT cvm_auth.authenticate($1) AS session', [tokenHash])).rows[0].session;
        if (!session) throw fail(401, 'UNAUTHORIZED');
        if (req.url === '/v1/session/renew') return (await db.query('SELECT cvm_auth.renew_session($1) AS result', [tokenHash])).rows[0].result;
        const claims = { sub: session.subject, aud: 'susu-cvm-test', role: 'anon', is_anonymous: true, exp: session.exp };
        await db.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
        await db.query('SET LOCAL ROLE anon');
        const value = (await db.query(query || rpcQuery(clientRpc, 'logout_member_session', {}))).rows[0].result;
        if (req.url === '/v1/session/logout') {
          await db.query('RESET ROLE');
          await db.query('SELECT cvm_auth.revoke_session($1)', [tokenHash]);
        }
        return value;
      });
      send(200, result ?? null);
    } catch (error) {
      const safe = publicError(error);
      // Never log request bodies, URLs, headers, database messages, PINs or tokens.
      if (safe.status >= 500) (options.log || console.error)(JSON.stringify({ event: 'request_failed', code: safe.code }));
      send(safe.status, { code: safe.code });
    }
  });
  server.maxConnections = 64;
  server.keepAliveTimeout = 5000;
  return server;
}
if (require.main === module) {
  const { Pool } = require('pg');
  const pool = new Pool({ max: 4, connectionTimeoutMillis: 3000, idleTimeoutMillis: 10000, application_name: 'susu-cvm-api' });
  pool.on('error', () => console.error('{"event":"pool_error"}'));
  const server = createServer(pool, { trustLocalProxy: true });
  const {Client}=require('pg');
  const {attachRealtime}=require('./realtime.cjs');
  const {listenDatabase}=require('./listener.cjs');
  const realtime=attachRealtime(server,pool,{trustLocalProxy:true});
  const stopListener=listenDatabase(Client,['susu_dorm_events'],(_channel,payload)=>realtime.changed(payload),()=>realtime.disconnected(),{onReady:()=>realtime.disconnected()});
  // Intentionally no environment override that could expose plaintext PINs/tokens.
  server.listen(8787, '127.0.0.1', () => console.log('{"event":"listening","port":8787}'));
  const stop = () => { realtime.close();void stopListener();server.close(async () => { await pool.end(); process.exit(0); }); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = { createServer, publicError, hash };
