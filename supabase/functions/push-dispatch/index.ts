import type { PushOutcome } from '../_shared/pushCore.ts';
import { classifyJPushCidResponse, classifyJPushResponse, makeJPushPayload, maySendToDevice, parsePushJobs, readPersistedPushRequest, readPushConfiguration, secretsMatch } from '../_shared/pushCore.ts';

const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return json(405,{ code: 'METHOD_NOT_ALLOWED' });
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!/^https:\/\/[^/]+$/.test(supabaseUrl) || !serviceRoleKey) return json(503,{code:'SERVER_NOT_CONFIGURED'});
  const received = request.headers.get('Authorization')?.replace(/^Bearer /,'') || '';
  if (received.length < 32 || received.length > 256) return json(401,{code:'UNAUTHORIZED'});
  const rpc = async (name: string, args: Record<string,unknown>): Promise<unknown> => {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { Authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error('RPC_UNAVAILABLE');
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  };
  let configuration = readPushConfiguration(key => Deno.env.get(key));
  try {
    if (configuration) {
      if (!await secretsMatch(received,configuration.dispatchSecret)) return json(401,{code:'UNAUTHORIZED'});
    } else {
      // The database checks the dispatch credential inside Vault before releasing provider secrets.
      if (await rpc('authorize_push_dispatch',{p_dispatch_secret:received}) !== true) return json(401,{code:'UNAUTHORIZED'});
      const stored = await rpc('get_push_dispatch_configuration',{}) as {mode?:string;appKey?:string;masterSecret?:string;testRegistrationIds?:string[]} | null;
      if (stored) {
        const values:Record<string,string|undefined> = {
          JPUSH_DELIVERY_MODE:stored.mode,JPUSH_APP_KEY:stored.appKey,JPUSH_MASTER_SECRET:stored.masterSecret,
          PUSH_DISPATCH_SECRET:received,SUPABASE_URL:supabaseUrl,SUPABASE_SERVICE_ROLE_KEY:serviceRoleKey,
          JPUSH_TEST_REGISTRATION_IDS:JSON.stringify(stored.testRegistrationIds || []),
        };
        configuration=readPushConfiguration(key=>values[key]);
      }
    }
  } catch { return json(503,{code:'CONFIGURATION_UNAVAILABLE'}); }
  // No queue claims or fake successes when provider credentials/mode are missing.
  if (!configuration) return json(503,{code:'PUSH_NOT_CONFIGURED'});
  const activeConfiguration=configuration;
  let providerConfigurationFailed = false;
  const summary = { claimed: 0, accepted: 0, retry: 0, rejected: 0, held: 0, stale: 0, errors: 0 };
  try {
    // Two groups of four fit inside the 120s lease even when CID allocation,
    // provider sends and every RPC approach their configured timeout.
    const jobs = parsePushJobs(await rpc('claim_push_notifications',{p_limit:8}));
    summary.claimed=jobs.length;
    let next=0;
    const worker = async () => {
      while (next < jobs.length) {
        const job=jobs[next++];
        try {
          if (await rpc('validate_push_claim',{p_notification_id:job.notificationId,p_claim_token:job.claimToken}) !== true) {summary.stale++;continue;}
          let outcome: PushOutcome;
          if (!maySendToDevice(activeConfiguration,job)) outcome={result:'held' as const,code:'TEST_DEVICE_NOT_ALLOWED'};
          else {
            try {
              const headers={Authorization:`Basic ${btoa(`${activeConfiguration.appKey}:${activeConfiguration.masterSecret}`)}`,'Content-Type':'application/json'};
              let payload=readPersistedPushRequest(job.providerRequest,job,activeConfiguration.appKey);
              let allocationFailure: Exclude<PushOutcome,{result:'accepted'}> | null=null;
              if (!payload) {
                // CID must come from JPush's allocation API, never from our own UUID generator.
                const response=await fetch('https://api.jpush.cn/v3/push/cid?count=1',{headers,signal:AbortSignal.timeout(8000)});
                const allocation=classifyJPushCidResponse(response.status,await response.text(),activeConfiguration.appKey);
                if (allocation.result!=='allocated') allocationFailure=allocation;
                else payload=readPersistedPushRequest(await rpc('persist_push_request',{
                  p_notification_id:job.notificationId,p_claim_token:job.claimToken,
                  p_request:{...makeJPushPayload(job,activeConfiguration.mode),cid:allocation.cid},
                }),job,activeConfiguration.appKey);
              }
              if (allocationFailure) outcome=allocationFailure;
              else if (!payload || await rpc('validate_push_claim',{p_notification_id:job.notificationId,p_claim_token:job.claimToken})!==true) {summary.stale++;continue;}
              else {
                const response=await fetch('https://api.jpush.cn/v3/push',{
                  method:'POST',headers,body:JSON.stringify(payload),signal:AbortSignal.timeout(8000),
                });
                outcome=classifyJPushResponse(response.status,await response.text());
              }
            } catch { outcome={result:'retry' as const,code:'PROVIDER_NETWORK'}; }
          }
          const finished=await rpc('finish_push_notification',{
            p_notification_id:job.notificationId,p_claim_token:job.claimToken,p_result:outcome.result,
            p_provider_message_id:outcome.result==='accepted'?outcome.messageId:null,
            p_error_code:outcome.result==='accepted'?null:outcome.code,
          });
          if (finished!==true) summary.stale++;
          else if (outcome.result==='invalid_token') summary.rejected++;
          else summary[outcome.result]++;
          if (outcome.result==='held' && outcome.code==='PROVIDER_CONFIGURATION') {
            providerConfigurationFailed = true;
            // Pause generation on bad provider credentials instead of failing/spamming every member.
            await rpc('set_push_delivery_enabled',{p_enabled:false});
          }
        } catch { summary.errors++; }
      }
    };
    await Promise.all(Array.from({length:Math.min(4,jobs.length)},worker));
    // Only aggregate, non-sensitive transport counters. Never log tokens, message bodies or secrets.
    console.info(JSON.stringify({event:'push_dispatch_completed',...summary}));
    return json(summary.errors || providerConfigurationFailed ? 503 : 200,summary);
  } catch {
    console.error(JSON.stringify({event:'push_dispatch_failed',code:'RPC_OR_BATCH_ERROR'}));
    return json(503,{code:'PUSH_DISPATCH_FAILED'});
  }
});
