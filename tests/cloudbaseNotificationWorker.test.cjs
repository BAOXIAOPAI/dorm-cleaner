const test = require('node:test');
const assert = require('node:assert/strict');
const { createNotificationWorker, createDirectNotificationWorker } = require('../cloudbase/functions/notification-worker/worker.ts');
const core = require('../supabase/functions/_shared/pushCore.ts');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const env = { CLOUDBASE_ENV_ID: 'susu-example-project', CLOUDBASE_APIKEY: 'server-only-fixture', JPUSH_APP_KEY: 'a'.repeat(24), JPUSH_MASTER_SECRET: 'b'.repeat(24) };
const job = { notificationId:id(1), claimToken:id(2), installationId:id(3), dormId:id(4), taskId:id(5), pollId:id(6), registrationId:'registrationTest', bindingEpoch:1, kind:'POLL_STARTED', title:'private task', expiresAt:new Date(Date.now()+3600000).toISOString() };
const cid = `${env.JPUSH_APP_KEY}-${id(7)}`;
function fixture(options = {}) {
  const calls = [], requests = [];
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (options.rpc) { const result = await options.rpc(name, args); if (result !== undefined) return result; }
    if (name === 'maintain_notifications') return { expiredDorms:0, cleaned:false };
    if (name === 'get_notification_delivery_state') return options.state || { enabled:true, mode:'test', testRegistrationIds:['registrationTest'] };
    if (name === 'claim_push_notifications') return options.jobs || [job];
    if (name === 'persist_push_request') return args.p_request;
    return true;
  };
  const fetcher = async (url, init) => {
    requests.push({ url, init });
    if (options.fetcher) return options.fetcher(url, init);
    return new Response(JSON.stringify(url.includes('/cid?') ? { cidlist:[cid] } : { msg_id:'12345678901234567890' }), { status:200 });
  };
  const getEnv = key => (options.env || env)[key];
  const run = options.direct ? createDirectNotificationWorker(getEnv, rpc, fetcher) : createNotificationWorker(getEnv, fetcher, rpc);
  return { run, calls, requests };
}
test('notification worker has no network path without a server key or for another environment', async () => {
  for (const config of [{ ...env, CLOUDBASE_APIKEY:'' }, { ...env, CLOUDBASE_ENV_ID:'other' }]) {
    const f = fixture({ env:config });
    assert.equal((await f.run()).code, 'SERVER_NOT_CONFIGURED');
    assert.equal(f.calls.length,0); assert.equal(f.requests.length,0);
  }
});
test('disabled delivery still maintains notifications; no provider call or claim', async () => {
  const f = fixture({ state:{ enabled:false, mode:null, testRegistrationIds:[] } });
  assert.equal((await f.run()).code,'DELIVERY_DISABLED');
  assert.deepEqual(f.calls.map(c=>c.name),['maintain_notifications','get_notification_delivery_state']);
  assert.equal(f.requests.length,0);
});
test('provider preflight validates credentials without touching messages or sending a push', async () => {
  const f = fixture(); const result = await f.run('validate-provider');
  assert.deepEqual(result,{ code:'PROVIDER_CREDENTIALS_VALID',valid:true,providerStatus:200 });
  assert.equal(f.calls.length,0); assert.equal(f.requests.length,1);
  assert.ok(f.requests[0].url.includes('/cid?'));
  assert.ok(!JSON.stringify(result).includes(cid));
});
test('provider preflight reports invalid credentials without leaking the provider response', async () => {
  const f = fixture({ fetcher:async()=>new Response(JSON.stringify({error:{message:'private provider response'}}),{status:401}) });
  assert.deepEqual(await f.run('validate-provider'),{ code:'PROVIDER_CONFIGURATION',valid:false,providerStatus:401 });
  assert.equal(f.calls.length,0);
});
test('credential preflight and invalid test state never claim jobs', async () => {
  for (const options of [{ env:{ ...env, JPUSH_MASTER_SECRET:'' } }, { state:{ enabled:true,mode:'test',testRegistrationIds:[] } }]) {
    const f = fixture(options); assert.equal((await f.run()).code,'PROVIDER_NOT_CONFIGURED');
    assert.ok(!f.calls.some(c=>c.name==='claim_push_notifications')); assert.equal(f.requests.length,0);
  }
});
test('one bounded batch sends only after persisting the provider CID and revalidating identity', async () => {
  const f = fixture(); const result = await f.run();
  assert.equal(result.accepted,1);
  assert.equal(f.calls.find(c=>c.name==='claim_push_notifications').args.p_limit,8);
  assert.deepEqual(f.calls.map(c=>c.name),['maintain_notifications','get_notification_delivery_state','claim_push_notifications','validate_push_claim','persist_push_request','validate_push_claim','finish_push_notification']);
  assert.equal(f.requests.length,2);
  assert.equal(JSON.parse(f.requests[1].init.body).cid,cid);
  assert.ok(!f.requests[1].init.body.includes('private task'));
  assert.equal(f.calls.at(-1).args.p_provider_message_id,'12345678901234567890');
  assert.ok(!JSON.stringify(result).includes(env.JPUSH_MASTER_SECRET));
});
test('a lost response retries the persisted CID and exact request without allocating another', async () => {
  const providerRequest = { ...core.makeJPushPayload(job,'test'), cid };
  const f = fixture({ jobs:[{ ...job, providerRequest }], fetcher:async()=>{ throw new Error('network'); } });
  assert.equal((await f.run()).retry,1);
  assert.equal(f.requests.length,1);
  assert.deepEqual(JSON.parse(f.requests[0].init.body),providerRequest);
  assert.equal(f.calls.at(-1).args.p_result,'retry');
});
test('new CloudBase notifications use approved Huawei WORK classification in both delivery modes', async () => {
  for (const mode of ['test','production']) {
    const f = fixture({state:{enabled:true,mode,testRegistrationIds:['registrationTest']}});
    await f.run();
    const request = f.calls.find(c=>c.name==='persist_push_request').args.p_request;
    assert.equal(request.options.classification,1);
    assert.deepEqual(request.options.third_party_channel.huawei,{category:'WORK',importance:'NORMAL'});
    assert.equal(request.options.third_party_channel.vivo?.push_mode,mode==='test'?1:undefined);
    assert.equal(request.notification.android.category,undefined);
    assert.equal(request.notification.android.priority,1);
    assert.deepEqual(JSON.parse(f.requests[1].init.body),request);
  }
});
test('new CVM work reminders classify both local JPush and vendor Huawei paths before persistence', async () => {
  for (const mode of ['test','production']) for (const kind of ['POLL_STARTED','POLL_APPROVED','POLL_REJECTED','POLL_EXPIRED','CLEANING_COMPLETED','POLL_REMINDER']) {
    const f = fixture({direct:true,jobs:[{...job,kind}],state:{enabled:true,mode,testRegistrationIds:['registrationTest']}});
    await f.run();
    const request = f.calls.find(c=>c.name==='persist_push_request').args.p_request;
    assert.equal(request.notification.android.category,'CATEGORY_REMINDER');
    // Every business notice uses HIGH priority + the HIGH-importance channel.
    assert.equal(request.notification.android.priority,1);
    assert.equal(request.notification.android.channel_id,'susu_actions');
    assert.deepEqual(request.notification.android.extras,{notification_id:job.notificationId,dorm_id:job.dormId,task_id:job.taskId,poll_id:job.pollId,kind});
    assert.deepEqual(request.options.third_party_channel.huawei,{category:'WORK',importance:'NORMAL'});
    assert.equal(request.options.classification,1);
    assert.equal(request.options.third_party_channel.vivo?.push_mode,mode==='test'?1:undefined);
    assert.deepEqual(JSON.parse(f.requests[1].init.body),request);
  }
});
test('CVM retries preserve the entire old request and CID even without a local category', async () => {
  const providerRequest = {...core.makeJPushPayload(job,'production'),cid};
  const f = fixture({direct:true,jobs:[{...job,providerRequest}]});
  assert.equal((await f.run()).accepted,1);
  assert.equal(f.requests.length,1);
  assert.deepEqual(JSON.parse(f.requests[0].init.body),providerRequest);
  assert.ok(!f.calls.some(c=>c.name==='persist_push_request'));
});
test('test allowlist and revoked in-flight claims prevent sends', async () => {
  const unlisted = fixture({ jobs:[{ ...job, registrationId:'registrationOther' }] });
  assert.equal((await unlisted.run()).held,1); assert.equal(unlisted.requests.length,0);
  let validations = 0;
  const revoked = fixture({ rpc:async name => name==='validate_push_claim' ? ++validations===1 : undefined });
  assert.equal((await revoked.run()).stale,1); assert.equal(revoked.requests.length,1);
  assert.ok(!revoked.calls.some(c=>c.name==='finish_push_notification'));
});
test('provider authorization failure disables sending and makes the invocation fail safely', async () => {
  const f = fixture({ fetcher:async()=>new Response('{}',{status:401}) });
  await assert.rejects(f.run(), /NOTIFICATION_BATCH_FAILED/);
  assert.equal(f.calls.at(-1).name,'set_push_delivery_enabled');
  assert.equal(f.calls.at(-1).args.p_enabled,false);
});
test('empty queue returns immediately without contacting the provider', async () => {
  const f = fixture({ jobs:[] }); assert.equal((await f.run()).claimed,0); assert.equal(f.requests.length,0);
});
test('actual CloudBase transport uses the authenticated RPC endpoint and never forwards event fields', async () => {
  const calls = [];
  const run = createNotificationWorker(key => env[key], async (url, init) => {
    calls.push({url,init});
    return new Response(JSON.stringify(url.endsWith('maintain_notifications') ? {} : {enabled:false,mode:null,testRegistrationIds:[]}));
  });
  assert.equal((await run()).code,'DELIVERY_DISABLED');
  assert.equal(calls.length,2);
  assert.equal(calls[0].url,`https://${env.CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/maintain_notifications`);
  assert.equal(calls[0].init.headers.Authorization,`Bearer ${env.CLOUDBASE_APIKEY}`);
  assert.equal(calls[0].init.body,'{}');
});
