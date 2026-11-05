import { classifyJPushCidResponse, classifyJPushResponse, makeJPushPayload, parsePushJobs, readPersistedPushRequest } from '../../../supabase/functions/_shared/pushCore';
import type { DeliveryMode, PushOutcome } from '../../../supabase/functions/_shared/pushCore';

type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;
type State = { enabled: boolean; mode: DeliveryMode | null; testRegistrationIds: string[] };
function deliveryState(value: unknown): State {
  const s = value as State | null;
  if (!s || typeof s.enabled !== 'boolean' || ![null, 'test', 'production'].includes(s.mode)
    || !Array.isArray(s.testRegistrationIds) || s.testRegistrationIds.length > 20
    || !s.testRegistrationIds.every(id => typeof id === 'string' && /^[A-Za-z0-9_-]{8,256}$/.test(id))) throw new Error('INVALID_DELIVERY_STATE');
  return s;
}

// Only the platform invokes this entry point. No public route, caller-supplied
// credentials, SQL or device IDs are accepted. The only optional action is a
// credential preflight that allocates a CID without claiming or sending jobs.
export function createNotificationWorker(env: (key: string) => string | undefined, fetcher: typeof fetch = fetch, suppliedRpc?: Rpc) {
  return createWorker(env, fetcher, suppliedRpc, true);
}

// Native CVM entry point: the caller supplies a local PostgreSQL transaction RPC.
// The CloudBase entry point above retains its environment/key guard unchanged.
export function createDirectNotificationWorker(env: (key: string) => string | undefined, rpc: Rpc, fetcher: typeof fetch = fetch) {
  return createWorker(env, fetcher, rpc, false);
}

function createWorker(env: (key: string) => string | undefined, fetcher: typeof fetch, suppliedRpc: Rpc | undefined, cloudbase: boolean) {
  return async (action: 'dispatch' | 'validate-provider' = 'dispatch') => {
    const envId = env('CLOUDBASE_ENV_ID') || '';
    const apiKey = env('CLOUDBASE_APIKEY') || '';
    if (cloudbase && (envId !== 'susu-example-project' || !apiKey)) return { code: 'SERVER_NOT_CONFIGURED' };
    const appKey = env('JPUSH_APP_KEY') || '', masterSecret = env('JPUSH_MASTER_SECRET') || '';
    const providerConfigured = /^[a-f0-9]{24}$/i.test(appKey) && /^[a-f0-9]{24,64}$/i.test(masterSecret);
    if (action === 'validate-provider') {
      if (!providerConfigured) return { code: 'PROVIDER_NOT_CONFIGURED', valid: false };
      try {
        const response = await fetcher('https://api.jpush.cn/v3/push/cid?count=1', {
          headers: { Authorization: `Basic ${btoa(`${appKey}:${masterSecret}`)}` }, signal: AbortSignal.timeout(8000),
        });
        const result = classifyJPushCidResponse(response.status, await response.text(), appKey);
        return { code: result.result === 'allocated' ? 'PROVIDER_CREDENTIALS_VALID' : result.code, valid: result.result === 'allocated', providerStatus: response.status };
      } catch { return { code: 'PROVIDER_NETWORK', valid: false }; }
    }
    const rpc: Rpc = suppliedRpc || (async (name, args) => {
      const response = await fetcher(`https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/${name}`, {
        method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args), signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error('RPC_UNAVAILABLE');
      const body = await response.text();
      return body ? JSON.parse(body) : null;
    });
    // Expire polls and clean retained diagnostics even when push is disabled.
    await rpc('maintain_notifications', {});
    const state = deliveryState(await rpc('get_notification_delivery_state', {}));
    if (!state.enabled) return { code: 'DELIVERY_DISABLED' };
    if (!providerConfigured || !state.mode || (state.mode === 'test' && !state.testRegistrationIds.length)) return { code: 'PROVIDER_NOT_CONFIGURED' };
    const mode = state.mode;
    const headers = { Authorization: `Basic ${btoa(`${appKey}:${masterSecret}`)}`, 'Content-Type': 'application/json' };
    const summary = { claimed: 0, accepted: 0, retry: 0, rejected: 0, held: 0, stale: 0, errors: 0 };
    // One bounded batch per timer: no perpetual loop, sleep or empty-queue polling.
    const jobs = parsePushJobs(await rpc('claim_push_notifications', { p_limit: 8 }));
    summary.claimed = jobs.length;
    let next = 0, configurationFailed = false;
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        try {
          if (await rpc('validate_push_claim', { p_notification_id: job.notificationId, p_claim_token: job.claimToken }) !== true) { summary.stale++; continue; }
          let outcome: PushOutcome;
          if (configurationFailed) outcome = { result: 'held', code: 'PROVIDER_CONFIGURATION' };
          else if (mode === 'test' && !state.testRegistrationIds.includes(job.registrationId)) outcome = { result: 'held', code: 'TEST_DEVICE_NOT_ALLOWED' };
          else {
            try {
              let payload = readPersistedPushRequest(job.providerRequest, job, appKey);
              let failure: Exclude<PushOutcome, { result: 'accepted' }> | null = null;
              if (!payload) {
                const response = await fetcher('https://api.jpush.cn/v3/push/cid?count=1', { headers, signal: AbortSignal.timeout(8000) });
                const allocation = classifyJPushCidResponse(response.status, await response.text(), appKey);
                if (allocation.result !== 'allocated') failure = allocation;
                else {
                  // Huawei WORK classification for this app was approved on 2026-11-02.
                  // Persist it with the CID; an existing retry keeps its exact original request.
                  const request = makeJPushPayload(job, mode);
                  if (!cloudbase) {
                    // Huawei also classifies notifications rendered locally by JPush.
                    // WORK maps to CATEGORY_REMINDER. Priority stays HIGH so the phone
                    // can request a banner and sound, subject to OS/user settings. The silent
                    // results channel delivered shade-only notices on 2026-11-05;
                    // HIGH-channel banner behavior still needs device verification.
                    // https://docs.jiguang.cn/jpush/client/Android/android_channel_id
                    const android = (request.notification as { android: Record<string, unknown> }).android;
                    android.category = 'CATEGORY_REMINDER';
                    android.priority = 1;
                  }
                  const options = request.options as Record<string, unknown>;
                  request.options = { ...options, classification: 1, third_party_channel: {
                    ...(options.third_party_channel as Record<string, unknown> || {}),
                    huawei: { category: 'WORK', importance: 'NORMAL' },
                  } };
                  payload = readPersistedPushRequest(await rpc('persist_push_request', {
                  p_notification_id: job.notificationId, p_claim_token: job.claimToken,
                  p_request: { ...request, cid: allocation.cid },
                }), job, appKey);
                }
              }
              if (failure) outcome = failure;
              else if (!payload || await rpc('validate_push_claim', { p_notification_id: job.notificationId, p_claim_token: job.claimToken }) !== true) { summary.stale++; continue; }
              else {
                const response = await fetcher('https://api.jpush.cn/v3/push', { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
                outcome = classifyJPushResponse(response.status, await response.text());
              }
            } catch { outcome = { result: 'retry', code: 'PROVIDER_NETWORK' }; }
          }
          if (outcome.result === 'held' && outcome.code === 'PROVIDER_CONFIGURATION') {
            configurationFailed = true;
            // Hold remaining leases immediately after recording this outcome.
          }
          const finished = await rpc('finish_push_notification', {
            p_notification_id: job.notificationId, p_claim_token: job.claimToken, p_result: outcome.result,
            p_provider_message_id: outcome.result === 'accepted' ? outcome.messageId : null,
            p_error_code: outcome.result === 'accepted' ? null : outcome.code,
          });
          if (finished !== true) summary.stale++;
          else if (outcome.result === 'invalid_token') summary.rejected++;
          else summary[outcome.result]++;
          if (configurationFailed) await rpc('set_push_delivery_enabled', { p_enabled: false });
        } catch { summary.errors++; }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
    // A provider acceptance is deliberately not called delivered or read.
    if (summary.errors || configurationFailed) throw new Error('NOTIFICATION_BATCH_FAILED');
    return { code: 'BATCH_COMPLETED', ...summary };
  };
}
