const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyJPushCidResponse, classifyJPushResponse, makeJPushPayload, parsePushJobs, readPersistedPushRequest, readPushConfiguration, maySendToDevice } = require('../supabase/functions/_shared/pushCore.ts');
const appKey='a'.repeat(24);
const uuid='00000000-0000-4000-8000-000000000001';
const job={notificationId:uuid,claimToken:uuid,registrationId:'RID_123456789',bindingEpoch:1,installationId:uuid,dormId:uuid,taskId:uuid,pollId:uuid,kind:'POLL_STARTED',title:'private task title',expiresAt:'2026-10-30T12:00:00.000Z',providerRequest:null};
test('provider CID is accepted only from one well-formed allocation for the configured app',()=>{
  const cid=`${appKey}-${uuid}`;
  assert.deepEqual(classifyJPushCidResponse(200,JSON.stringify({cidlist:[cid]}),appKey),{result:'allocated',cid});
  for(const response of [{cidlist:[uuid]},{cidlist:[`${'b'.repeat(24)}-${uuid}`]},{cidlist:[cid,cid]},{cidlist:[]}]) {
    assert.equal(classifyJPushCidResponse(200,JSON.stringify(response),appKey).result,'retry');
  }
  assert.equal(classifyJPushCidResponse(503,'',appKey).result,'retry');
  assert.equal(classifyJPushCidResponse(401,'',appKey).result,'held');
});
test('retry uses the saved CID and complete request without rebuilding target or payload',()=>{
  const now=Date.parse('2026-10-30T11:00:00.000Z');
  const request={...makeJPushPayload(job,'test',now),cid:`${appKey}-${uuid}`};
  const retry=parsePushJobs([{...job,claimToken:'00000000-0000-4000-8000-000000000002',providerRequest:request}])[0];
  assert.equal(readPersistedPushRequest(retry.providerRequest,retry,appKey),request);
  assert.equal(request.options.time_to_live,3600);
  assert.throws(()=>readPersistedPushRequest(request,{...retry,registrationId:'RID_OTHER_DEVICE'},appKey),/INVALID_PROVIDER_REQUEST/);
  assert.throws(()=>readPersistedPushRequest(request,retry,'b'.repeat(24)),/INVALID_PROVIDER_REQUEST/);
  assert.throws(()=>readPersistedPushRequest({...request,cid:uuid},retry,appKey),/INVALID_PROVIDER_REQUEST/);
  assert.equal(readPersistedPushRequest(null,job,appKey),null);
});
test('lock-screen request contains generic wording and validated routing IDs',()=>{
  const payload=makeJPushPayload(job,'test',Date.parse('2026-10-30T11:00:00.000Z'));
  assert.equal(JSON.stringify(payload).includes(job.title),false);
  assert.equal(payload.notification.android.channel_id,'susu_actions');
  // Preserve the foreground preference; this assertion is not device delivery evidence.
  assert.equal(payload.notification.android.display_foreground,'1');
  // Every kind must land on the HIGH-importance channel: the silent results
  // channel previously made delivered notifications look like no notification.
  for (const kind of ['POLL_STARTED','POLL_APPROVED','POLL_REJECTED','POLL_EXPIRED','CLEANING_COMPLETED','POLL_REMINDER']) {
    const each=makeJPushPayload({...job,kind},'test',Date.parse('2026-10-30T11:00:00.000Z'));
    assert.equal(each.notification.android.channel_id,'susu_actions',kind);
    assert.equal(each.notification.android.priority,1,kind);
  }
  assert.deepEqual(payload.notification.android.intent,{url:'intent:#Intent;action=android.intent.action.MAIN;end'});
  assert.deepEqual(payload.options.third_party_channel,{vivo:{push_mode:1}});
  assert.throws(()=>makeJPushPayload(job,'production',Date.parse(job.expiresAt)),/EXPIRED/);
});
test('large provider message IDs keep their decimal precision and failures stay explicit',()=>{
  assert.deepEqual(classifyJPushResponse(200,'{"msg_id":12345678901234567890}'),{result:'accepted',messageId:'12345678901234567890'});
  assert.equal(classifyJPushResponse(200,'{}').result,'retry');
  assert.equal(classifyJPushResponse(429,'{}').result,'retry');
  assert.equal(classifyJPushResponse(401,'{}').result,'held');
  assert.equal(classifyJPushResponse(400,'{"error":{"code":1011}}').result,'invalid_token');
  assert.equal(classifyJPushResponse(400,'{"error":{"code":1012}}').result,'retry');
  assert.equal(classifyJPushResponse(400,'{"error":{"code":1008}}').result,'held');
});
test('missing provider credentials or empty test allowlist cannot enable sending',()=>{
  const env={JPUSH_DELIVERY_MODE:'test',JPUSH_APP_KEY:appKey,JPUSH_MASTER_SECRET:'b'.repeat(24),PUSH_DISPATCH_SECRET:'s'.repeat(64),SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only',JPUSH_TEST_REGISTRATION_IDS:'[]'};
  assert.equal(readPushConfiguration(key=>env[key]),null);
  env.JPUSH_TEST_REGISTRATION_IDS=JSON.stringify([job.registrationId]);
  const config=readPushConfiguration(key=>env[key]);
  assert.ok(config);
  assert.equal(maySendToDevice(config,job),true);
  assert.equal(maySendToDevice(config,{...job,registrationId:'RID_NOT_ALLOWED'}),false);
  delete env.JPUSH_MASTER_SECRET;
  assert.equal(readPushConfiguration(key=>env[key]),null);
});
