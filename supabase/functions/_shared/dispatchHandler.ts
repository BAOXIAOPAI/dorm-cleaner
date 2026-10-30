import type { PushOutcome } from './pushCore.ts';
import { classifyJPushCidResponse, classifyJPushResponse, makeJPushPayload, maySendToDevice, parsePushJobs, readPersistedPushRequest, readPushConfiguration } from './pushCore.ts';

type Action = 'dispatch' | 'validate-provider';
const tokenPattern = /^v1\.[0-9]{10,12}\.[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.[a-f0-9]{64}$/;
const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function readAction(body: string): Action | null {
  if (body.length > 1024) return null;
  try {
    const value = body.trim() ? JSON.parse(body) : {};
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => key !== 'action')) return null;
    return value.action === undefined || value.action === 'dispatch' ? 'dispatch' : value.action === 'validate-provider' ? 'validate-provider' : null;
  } catch { return null; }
}

function providerCredentials(value: unknown): { appKey: string; masterSecret: string } | null {
  const credentials = value as { appKey?: unknown; masterSecret?: unknown } | null;
  if (!credentials || typeof credentials.appKey !== 'string' || !/^[a-f0-9]{24,64}$/i.test(credentials.appKey)
    || typeof credentials.masterSecret !== 'string' || !/^[a-f0-9]{24,64}$/i.test(credentials.masterSecret)) return null;
  return { appKey: credentials.appKey, masterSecret: credentials.masterSecret };
}

// Dependencies are explicit so regression tests exercise the real handler,
// including the no-claim/no-send credential preflight and all auth branches.
export function createPushDispatchHandler(env: (key: string) => string | undefined, fetcher: typeof fetch = fetch, logger: Pick<Console, 'info' | 'error'> = console) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return json(405, { code: 'METHOD_NOT_ALLOWED' });
    const supabaseUrl = env('SUPABASE_URL') || '';
    const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!/^https:\/\/[^/]+$/.test(supabaseUrl) || !serviceRoleKey) return json(503, { code: 'SERVER_NOT_CONFIGURED' });
    const received = request.headers.get('Authorization')?.replace(/^Bearer /, '') || '';
    if (!tokenPattern.test(received)) return json(401, { code: 'UNAUTHORIZED' });
    let action: Action | null;
    try { action = readAction(await request.text()); } catch { return json(400, { code: 'INVALID_REQUEST' }); }
    if (!action) return json(400, { code: 'INVALID_REQUEST' });
    const rpc = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
      const response = await fetcher(`${supabaseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST', headers: { Authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(args), signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error('RPC_UNAVAILABLE');
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    };
    // No environment/static-secret bypass. The database verifies HMAC, age,
    // action and atomically consumes the nonce before releasing any credentials.
    try {
      if (await rpc('authorize_push_dispatch', { p_dispatch_secret: received, p_action: action }) !== true) return json(401, { code: 'UNAUTHORIZED' });
    } catch { return json(503, { code: 'AUTHORIZATION_UNAVAILABLE' }); }

    if (action === 'validate-provider') {
      let credentials;
      try { credentials = providerCredentials(await rpc('get_push_provider_credentials', {})); }
      catch { return json(503, { valid: false, code: 'CONFIGURATION_UNAVAILABLE' }); }
      if (!credentials) return json(503, { valid: false, code: 'PROVIDER_NOT_CONFIGURED' });
      try {
        // Allocate a CID only. No mode/allowlist is needed; never claim a job,
        // send a push, return the CID, or log the provider response/credentials.
        const response = await fetcher('https://api.jpush.cn/v3/push/cid?count=1', {
          headers: { Authorization: `Basic ${btoa(`${credentials.appKey}:${credentials.masterSecret}`)}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        const result = classifyJPushCidResponse(response.status, await response.text(), credentials.appKey);
        return result.result === 'allocated'
          ? json(200, { valid: true, code: 'PROVIDER_CREDENTIALS_VALID', providerStatus: response.status })
          : json(503, { valid: false, code: result.code, providerStatus: response.status });
      } catch { return json(503, { valid: false, code: 'PROVIDER_NETWORK' }); }
    }

    let configuration;
    try {
      const stored = await rpc('get_push_dispatch_configuration', {}) as { mode?: string; appKey?: string; masterSecret?: string; testRegistrationIds?: string[] } | null;
      const values: Record<string, string | undefined> = stored ? {
        JPUSH_DELIVERY_MODE: stored.mode, JPUSH_APP_KEY: stored.appKey, JPUSH_MASTER_SECRET: stored.masterSecret,
        // Compatibility field of the pure configuration parser, never compared
        // as a static secret. Authentication above has already consumed this token.
        PUSH_DISPATCH_SECRET: received, SUPABASE_URL: supabaseUrl, SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
        JPUSH_TEST_REGISTRATION_IDS: JSON.stringify(stored.testRegistrationIds || []),
      } : {};
      configuration = readPushConfiguration(key => values[key]);
    } catch { return json(503, { code: 'CONFIGURATION_UNAVAILABLE' }); }
    if (!configuration) return json(503, { code: 'PUSH_NOT_CONFIGURED' });
    const activeConfiguration = configuration;
    let providerConfigurationFailed = false;
    const summary = { claimed: 0, accepted: 0, retry: 0, rejected: 0, held: 0, stale: 0, errors: 0 };
    try {
      const jobs = parsePushJobs(await rpc('claim_push_notifications', { p_limit: 8 }));
      summary.claimed = jobs.length;
      let next = 0;
      const worker = async () => {
        while (next < jobs.length) {
          const job = jobs[next++];
          try {
            if (await rpc('validate_push_claim', { p_notification_id: job.notificationId, p_claim_token: job.claimToken }) !== true) { summary.stale++; continue; }
            let outcome: PushOutcome;
            if (!maySendToDevice(activeConfiguration, job)) outcome = { result: 'held', code: 'TEST_DEVICE_NOT_ALLOWED' };
            else {
              try {
                const headers = { Authorization: `Basic ${btoa(`${activeConfiguration.appKey}:${activeConfiguration.masterSecret}`)}`, 'Content-Type': 'application/json' };
                let payload = readPersistedPushRequest(job.providerRequest, job, activeConfiguration.appKey);
                let allocationFailure: Exclude<PushOutcome, { result: 'accepted' }> | null = null;
                if (!payload) {
                  const response = await fetcher('https://api.jpush.cn/v3/push/cid?count=1', { headers, signal: AbortSignal.timeout(8000) });
                  const allocation = classifyJPushCidResponse(response.status, await response.text(), activeConfiguration.appKey);
                  if (allocation.result !== 'allocated') allocationFailure = allocation;
                  else payload = readPersistedPushRequest(await rpc('persist_push_request', {
                    p_notification_id: job.notificationId, p_claim_token: job.claimToken,
                    p_request: { ...makeJPushPayload(job, activeConfiguration.mode), cid: allocation.cid },
                  }), job, activeConfiguration.appKey);
                }
                if (allocationFailure) outcome = allocationFailure;
                else if (!payload || await rpc('validate_push_claim', { p_notification_id: job.notificationId, p_claim_token: job.claimToken }) !== true) { summary.stale++; continue; }
                else {
                  const response = await fetcher('https://api.jpush.cn/v3/push', { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
                  outcome = classifyJPushResponse(response.status, await response.text());
                }
              } catch { outcome = { result: 'retry', code: 'PROVIDER_NETWORK' }; }
            }
            const finished = await rpc('finish_push_notification', {
              p_notification_id: job.notificationId, p_claim_token: job.claimToken, p_result: outcome.result,
              p_provider_message_id: outcome.result === 'accepted' ? outcome.messageId : null,
              p_error_code: outcome.result === 'accepted' ? null : outcome.code,
            });
            if (finished !== true) summary.stale++;
            else if (outcome.result === 'invalid_token') summary.rejected++;
            else summary[outcome.result]++;
            if (outcome.result === 'held' && outcome.code === 'PROVIDER_CONFIGURATION') {
              providerConfigurationFailed = true;
              await rpc('set_push_delivery_enabled', { p_enabled: false });
            }
          } catch { summary.errors++; }
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
      logger.info(JSON.stringify({ event: 'push_dispatch_completed', ...summary }));
      return json(summary.errors || providerConfigurationFailed ? 503 : 200, summary);
    } catch {
      logger.error(JSON.stringify({ event: 'push_dispatch_failed', code: 'RPC_OR_BATCH_ERROR' }));
      return json(503, { code: 'PUSH_DISPATCH_FAILED' });
    }
  };
}
