// Pure, secret-free payload and outcome helpers, shared with Node regression tests.
export interface PushJob {
  notificationId: string; claimToken: string; registrationId: string; bindingEpoch: number;
  installationId: string; dormId: string; taskId: string; pollId: string;
  kind: 'POLL_STARTED' | 'POLL_APPROVED' | 'POLL_REJECTED' | 'POLL_EXPIRED' | 'CLEANING_COMPLETED' | 'POLL_REMINDER';
  title: string; expiresAt: string; providerRequest?: Record<string, unknown> | null;
}
export type DeliveryMode = 'test' | 'production';
export interface PushConfiguration {
  mode: DeliveryMode; appKey: string; masterSecret: string; dispatchSecret: string;
  supabaseUrl: string; serviceRoleKey: string; testRegistrationIds: ReadonlySet<string>;
}
export type PushOutcome =
  | { result: 'accepted'; messageId: string }
  | { result: 'retry' | 'invalid_token' | 'rejected' | 'held'; code: string };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const kinds = ['POLL_STARTED','POLL_APPROVED','POLL_REJECTED','POLL_EXPIRED','CLEANING_COMPLETED','POLL_REMINDER'];
const cidPattern = /^[a-f0-9]{24}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function parsePushJobs(value: unknown): PushJob[] {
  if (!Array.isArray(value) || value.length > 50) throw new Error('INVALID_BATCH');
  return value.map((value) => {
    const j = value as PushJob;
    if (!j || ![j.notificationId,j.claimToken,j.installationId,j.dormId,j.taskId,j.pollId].every(id => typeof id === 'string' && uuid.test(id))
      || typeof j.registrationId !== 'string' || !/^[A-Za-z0-9_-]{8,256}$/.test(j.registrationId)
      || !Number.isSafeInteger(j.bindingEpoch) || j.bindingEpoch < 1 || !kinds.includes(j.kind)
      || typeof j.expiresAt !== 'string' || !Number.isFinite(Date.parse(j.expiresAt))
      || (j.providerRequest != null && (typeof j.providerRequest !== 'object' || Array.isArray(j.providerRequest)))) throw new Error('INVALID_JOB');
    return j;
  });
}
export function readPersistedPushRequest(value: unknown, job: PushJob, appKey: string): Record<string, unknown> | null {
  if (value == null) return null;
  const request = value as Record<string, unknown>;
  const audience = request.audience as {registration_id?:unknown} | undefined;
  const android = (request.notification as {android?:{extras?:Record<string,unknown>}} | undefined)?.android;
  const ids = audience?.registration_id;
  if (typeof request !== 'object' || Array.isArray(request) || typeof request.cid !== 'string' || !cidPattern.test(request.cid)
    || !request.cid.toLowerCase().startsWith(`${appKey.toLowerCase()}-`) || !Array.isArray(ids) || ids.length!==1 || ids[0]!==job.registrationId
    || android?.extras?.notification_id!==job.notificationId || android.extras.dorm_id!==job.dormId
    || android.extras.task_id!==job.taskId || android.extras.poll_id!==job.pollId) throw new Error('INVALID_PROVIDER_REQUEST');
  return request;
}
export function classifyJPushCidResponse(status: number, body: string, appKey: string): {result:'allocated';cid:string} | Exclude<PushOutcome,{result:'accepted'}> {
  if (status<200 || status>=300) return classifyJPushResponse(status,body) as Exclude<PushOutcome,{result:'accepted'}>;
  if (body.length>8192) return {result:'retry',code:'INVALID_PROVIDER_RESPONSE'};
  try {
    const data=JSON.parse(body) as {cidlist?:unknown};
    if (Array.isArray(data.cidlist) && data.cidlist.length===1 && typeof data.cidlist[0]==='string'
      && cidPattern.test(data.cidlist[0]) && data.cidlist[0].toLowerCase().startsWith(`${appKey.toLowerCase()}-`)) return {result:'allocated',cid:data.cidlist[0]};
  } catch { /* A malformed response is never used as a synthetic CID. */ }
  return {result:'retry',code:'INVALID_PROVIDER_RESPONSE'};
}
export function readPushConfiguration(env: (key: string) => string | undefined): PushConfiguration | null {
  const mode = env('JPUSH_DELIVERY_MODE');
  const appKey = env('JPUSH_APP_KEY') || '';
  const masterSecret = env('JPUSH_MASTER_SECRET') || '';
  const dispatchSecret = env('PUSH_DISPATCH_SECRET') || '';
  const supabaseUrl = env('SUPABASE_URL') || '';
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY') || '';
  if ((mode !== 'test' && mode !== 'production') || !/^[a-f0-9]{24,64}$/i.test(appKey)
    || !/^[a-f0-9]{24,64}$/i.test(masterSecret) || dispatchSecret.length < 32
    || !/^https:\/\/[^/]+$/.test(supabaseUrl) || !serviceRoleKey) return null;
  let ids: unknown;
  try { ids = JSON.parse(env('JPUSH_TEST_REGISTRATION_IDS') || '[]'); } catch { return null; }
  if (!Array.isArray(ids) || ids.length > 20 || !ids.every(id => typeof id === 'string' && /^[A-Za-z0-9_-]{8,256}$/.test(id))) return null;
  if (mode === 'test' && !ids.length) return null;
  return { mode, appKey, masterSecret, dispatchSecret, supabaseUrl, serviceRoleKey, testRegistrationIds: new Set(ids) };
}
export function maySendToDevice(configuration: PushConfiguration, job: PushJob): boolean {
  return configuration.mode === 'production' || configuration.testRegistrationIds.has(job.registrationId);
}
export function makeJPushPayload(job: PushJob, mode: DeliveryMode, now = Date.now()): Record<string, unknown> {
  const ttl = Math.min(86400, Math.floor((Date.parse(job.expiresAt) - now) / 1000));
  if (ttl < 1) throw new Error('EXPIRED');
  // Never place task titles, names, invite codes or authentication data on a lock screen.
  const title = job.kind === 'POLL_APPROVED' && job.title === '轮到你打扫了' ? '轮到你打扫了'
    : job.kind === 'POLL_STARTED' ? '有新的清洁投票'
    : job.kind === 'POLL_REMINDER' ? '投票还没结束'
    : job.kind === 'CLEANING_COMPLETED' ? '打扫已完成' : '投票有了新结果';
  // Every business notice uses the HIGH-importance channel and high priority so the
  // phone can show a banner/sound when OS and user settings permit. The old silent "results" channel made users
  // believe nothing had arrived (confirmed on device 2026-11-05).
  return {
    platform: ['android'], audience: { registration_id: [job.registrationId] },
    // Keep the foreground display preference introduced on 2026-11-04.
    // The subsequent locked-phone failure persisted; this is not a proven fix
    // for the Huawei delivery/display incident.
    notification: { android: { title: '苏宿', channel_id: 'susu_actions', priority: 1, display_foreground: '1', alert: `${title}，打开查看最新状态。`,
      intent: { url: 'intent:#Intent;action=android.intent.action.MAIN;end' },
      extras: { notification_id: job.notificationId, dorm_id: job.dormId, task_id: job.taskId, poll_id: job.pollId, kind: job.kind } } },
    // Forced ospush routing is VIP-only. Keep the free-account secondary_push
    // default, which still falls back to the configured vendor when offline.
    options: { time_to_live: ttl, ...(mode === 'test' ? { third_party_channel: { vivo: { push_mode: 1 } } } : {}) },
  };
}
export function classifyJPushResponse(status: number, body: string): PushOutcome {
  if (status === 429) return { result: 'retry', code: 'PROVIDER_RATE_LIMIT' };
  if (status >= 500) return { result: 'retry', code: 'PROVIDER_UNAVAILABLE' };
  if (status === 401 || status === 403) return { result: 'held', code: 'PROVIDER_CONFIGURATION' };
  if (body.length > 8192) return { result: 'retry', code: 'INVALID_PROVIDER_RESPONSE' };
  let data: { error?: { code?: number } };
  try { data = JSON.parse(body); } catch { return { result: 'retry', code: 'INVALID_PROVIDER_RESPONSE' }; }
  if (status >= 200 && status < 300 && !data.error) {
    // Read decimal msg_id without Number conversion: provider ids can exceed JS's safe integer range.
    const match = /"msg_id"\s*:\s*(?:"([0-9]{1,40})"|([0-9]{1,40})(?=\s*[,}]))/.exec(body);
    return match ? { result: 'accepted', messageId: match[1] || match[2] } : { result: 'retry', code: 'INVALID_PROVIDER_RESPONSE' };
  }
  if (data.error?.code === 1011) return { result: 'invalid_token', code: 'PROVIDER_NO_TARGET' };
  if (data.error?.code === 1012) return { result: 'retry', code: 'PROVIDER_RATE_LIMIT' };
  if (data.error?.code === 1008 || data.error?.code === 1016 || data.error?.code === 1019) return { result: 'held', code: 'PROVIDER_CONFIGURATION' };
  return { result: 'rejected', code: 'PROVIDER_REJECTED' };
}
export async function secretsMatch(received: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a,b] = await Promise.all([crypto.subtle.digest('SHA-256',encoder.encode(received)),crypto.subtle.digest('SHA-256',encoder.encode(expected))]);
  const left = new Uint8Array(a); const right = new Uint8Array(b);
  let difference = 0; for (let i=0;i<left.length;i++) difference |= left[i] ^ right[i];
  return difference === 0;
}
