// Live acceptance with synthetic data only. Root must verify delivery is disabled first.
// node --env-file=.env.local scripts/verify-notifications-cloud.cjs --create-test-data --delivery-disabled-confirmed
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomInt, randomUUID } = require('node:crypto');
const { createClient } = require('@supabase/supabase-js');

if (!process.argv.includes('--create-test-data') || !process.argv.includes('--delivery-disabled-confirmed')) {
  console.error('Refusing live writes. Requires --create-test-data and --delivery-disabled-confirmed after an administrator verifies push delivery is disabled.');
  process.exit(1);
}
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) { console.error('Missing public Supabase configuration.'); process.exit(1); }

const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const run = randomBytes(8).toString('hex');
const testPin = String(randomInt(100000, 1000000));
const manifest = { purpose: 'susu-notification-cloud-acceptance', createdAt: new Date().toISOString(), dormIds: [], authUserIds: [] };
const directory = path.resolve(__dirname, '../dist/backups');
const manifestPath = path.join(directory, `notification-cloud-${run}.json`);
fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
function saveManifest() {
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
}
saveManifest();

const abort = new AbortController();
let cleaningUp = false;
const clients = Array.from({ length: 4 }, () => createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: (input, options) => fetch(input, { ...options, signal: AbortSignal.any([
    ...(options?.signal ? [options.signal] : []), AbortSignal.timeout(cleaningUp ? 3000 : 15000),
    ...(cleaningUp ? [] : [abort.signal]),
  ]) }) },
}));
let phase = 'authentication';
let channel;
let subscriptionTimer;
let eventTimer;
let resolveEvent;
let rejectEvent;
let expectedTask;
const received = [];

class SmokeFailure extends Error {
  constructor(label, code = 'ASSERTION') { super(label); this.code = code; }
}
function safeCode(error) {
  if (typeof error?.code === 'string' && /^(?:[0-9A-Z]{4,12}|PGRST[0-9]{3})$/.test(error.code)) return error.code;
  if (typeof error?.status === 'number' && Number.isInteger(error.status)) return `HTTP${error.status}`;
  return 'UNEXPECTED';
}
function check(condition, label) { if (!condition) throw new SmokeFailure(label); }
async function rpc(client, name, args) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new SmokeFailure(`${name} failed`, safeCode(error));
  if (typeof data?.error === 'string') throw new SmokeFailure(`${name} returned a business rejection`);
  return data;
}
async function expectDenied(request, code, label) {
  const result = await request;
  check(result.error?.code === code, label);
}
async function inbox(index, pollId) {
  let query = clients[index].from('member_notifications')
    .select('id,dorm_id,member_id,task_id,poll_id,kind,title,body,alert,read_at').eq('dorm_id', manifest.dormIds[0]);
  if (pollId) query = query.eq('poll_id', pollId);
  const { data, error } = await query;
  if (error) throw new SmokeFailure('notification read failed', safeCode(error));
  return data;
}
async function cleanTask(taskId, actor, identities) {
  return rpc(clients[actor], 'complete_cleaning', { p_task_id: taskId, p_actor_id: identities[actor].member.id, p_note: '通知自动验收（合成数据）' });
}

async function acceptance() {
  for (const client of clients) {
    const { data, error } = await client.auth.signInAnonymously();
    if (error) throw new SmokeFailure('anonymous sign-in failed', safeCode(error));
    check(uuid(data.user?.id), 'anonymous user ID invalid');
    manifest.authUserIds.push(data.user.id); saveManifest();
  }
  check(new Set(manifest.authUserIds).size === 4, 'test identities must be independent');
  phase = 'synthetic dorm';
  const leader = await rpc(clients[0], 'join_or_create_dorm', {
    p_dorm_name: `通知自动验收（可删除）${run}`, p_dorm_code: '', p_member_name: `验收舍长-${run}`,
    p_pin: testPin, p_is_creating: true,
  });
  check(uuid(leader?.dorm?.id) && uuid(leader?.member?.id), 'created identity invalid');
  manifest.dormIds.push(leader.dorm.id); saveManifest();
  const identities = [leader];
  for (let index = 1; index < 4; index++) {
    const identity = await rpc(clients[index], 'join_or_create_dorm', {
      p_dorm_name: '', p_dorm_code: leader.dorm.code, p_member_name: `验收室友${index}-${run}`,
      p_pin: testPin, p_is_creating: false,
    });
    check(uuid(identity?.member?.id) && identity.dorm.id === leader.dorm.id, 'joined identity invalid');
    identities.push(identity);
  }
  check(new Set(identities.map(identity => identity.member.id)).size === 4, 'test members must be new and distinct');
  const initial = await rpc(clients[0], 'get_dorm_details', { p_dorm_id: leader.dorm.id });
  check(initial.members.length === 4 && initial.tasks.length === 0, 'fixture must start with four members and no tasks');
  check(initial.members.every(member => Object.keys(member).every(field => !/pin/i.test(field))), 'public member payload contains a PIN field');
  const makeTask = (title, order) => rpc(clients[0], 'create_cleaning_task', {
    p_dorm_id: leader.dorm.id, p_actor_id: leader.member.id, p_title: title, p_description: '',
    p_member_ids: order.map(index => identities[index].member.id),
  });
  const start = (task, actor) => rpc(clients[actor], 'create_cleaning_poll', {
    p_dorm_id: leader.dorm.id, p_task_id: task.id, p_actor_id: identities[actor].member.id, p_reason: '通知自动验收（合成数据）',
  });
  const task = await makeTask('通知验收：普通投票', [1, 0, 2, 3]);
  expectedTask = task.id;

  phase = 'Realtime subscription';
  channel = clients[2].channel(`notification-acceptance-${run}`, {
    config: { postgres_changes_options: { wait: true, timeout: 15000 } },
  }).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'member_notifications', filter: `member_id=eq.${identities[2].member.id}` }, payload => {
    const row = payload.new;
    if (row.task_id !== expectedTask || row.kind !== 'POLL_STARTED') return;
    received.push(row); resolveEvent?.();
  });
  await new Promise((resolve, reject) => {
    subscriptionTimer = setTimeout(() => reject(new SmokeFailure('Realtime subscription timed out', 'TIMEOUT')), 20000);
    channel.subscribe(status => {
      if (status === 'SUBSCRIBED') { clearTimeout(subscriptionTimer); resolve(); }
      else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
        clearTimeout(subscriptionTimer); reject(new SmokeFailure('Realtime subscription rejected', 'REALTIME'));
      }
    });
  });
  phase = 'voting event and personal isolation';
  const event = new Promise((resolve, reject) => {
    resolveEvent = resolve; rejectEvent = reject;
    eventTimer = setTimeout(() => reject(new SmokeFailure('notification INSERT not delivered', 'TIMEOUT')), 20000);
  });
  const [poll] = await Promise.all([start(task, 1), event]);
  clearTimeout(eventTimer); resolveEvent = null; rejectEvent = null;
  check(poll.status === 'ACTIVE', 'four-member poll must remain active after initiation');
  check(received.length >= 1 && received.every(row => row.member_id === identities[2].member.id && row.dorm_id === leader.dorm.id && row.alert === true), 'Realtime event must belong to its recipient');
  const before = [];
  for (let index = 0; index < 4; index++) {
    const rows = await inbox(index, poll.id); before.push(rows);
    check(rows.length === 1 && rows[0].member_id === identities[index].member.id && rows[0].kind === 'POLL_STARTED', 'each member sees exactly their own starting message');
    check(rows[0].alert === (index !== 1), 'ordinary initiator echo must not alert');
    const other = await clients[index].from('member_notifications').select('id').eq('dorm_id', leader.dorm.id).eq('member_id', identities[(index + 1) % 4].member.id);
    check(!other.error && other.data.length === 0, 'another member inbox must be hidden by RLS');
  }
  const readable = before[2][0];
  await expectDenied(clients[3].rpc('mark_notification_read', { p_notification_id: readable.id }), '42501', 'another member cannot mark a message read');
  await rpc(clients[2], 'mark_notification_read', { p_notification_id: readable.id });
  const firstRead = (await inbox(2, poll.id))[0].read_at;
  check(typeof firstRead === 'string', 'owned message must become read');
  await rpc(clients[2], 'mark_notification_read', { p_notification_id: readable.id });
  check((await inbox(2, poll.id))[0].read_at === firstRead, 'mark-read retry must preserve first timestamp');
  await expectDenied(clients[2].from('member_notifications').update({ read_at: null }).eq('id', readable.id), '42501', 'direct message updates must be denied');

  phase = 'approval, completion and duplicate protection';
  const voted = await rpc(clients[2], 'cast_cleaning_vote', { p_poll_id: poll.id, p_actor_id: identities[2].member.id, p_decision: 'AGREE' });
  check(voted.task.status === 'PENDING_CLEAN', 'half of frozen four-member electorate must approve');
  for (let index = 0; index < 4; index++) {
    const result = (await inbox(index, poll.id)).filter(row => row.kind === 'POLL_APPROVED');
    check(result.length === 1 && result[0].alert === (index !== 2), 'result must alert other members and suppress resolving actor echo');
  }
  const cleaned = await cleanTask(task.id, 1, identities);
  check(cleaned.status === 'CLEAN' && cleaned.currentRosterIndex === 1, 'completion must advance the roster once');
  const counts = [];
  for (let index = 0; index < 4; index++) {
    const rows = await inbox(index, poll.id); counts.push(rows.length);
    const complete = rows.filter(row => row.kind === 'CLEANING_COMPLETED');
    check(complete.length === 1 && complete[0].alert === (index !== 1), 'completion alerts other members once');
  }
  await expectDenied(clients[1].rpc('complete_cleaning', { p_task_id: task.id, p_actor_id: identities[1].member.id, p_note: '' }), 'P0001', 'repeated completion must reject');
  for (let index = 0; index < 4; index++) check((await inbox(index, poll.id)).length === counts[index], 'duplicate completion must not add a message');
  const finished = await rpc(clients[0], 'get_dorm_details', { p_dorm_id: leader.dorm.id });
  check(finished.logs.length === 1 && finished.logs[0].memberId === identities[1].member.id, 'completion record must belong to the assignee once');

  phase = 'direct pass semantics';
  for (const assignee of [0, 3]) {
    const directTask = await makeTask(`通知验收：舍长直接通过${assignee}`, [assignee, ...[0, 1, 2, 3].filter(index => index !== assignee)]);
    const directPoll = await start(directTask, 0);
    check(directPoll.status === 'APPROVED', 'leader creation must resolve immediately');
    for (let index = 0; index < 4; index++) {
      const rows = await inbox(index, directPoll.id);
      check(rows.length === 1 && rows[0].kind === 'POLL_APPROVED', 'direct pass must not publish a transient started message');
      check(rows[0].alert === (index !== 0 || assignee === 0), 'self-assigned actor must receive assignment alert; other self echoes stay silent');
    }
    await cleanTask(directTask.id, assignee, identities);
  }

  phase = 'diagnostic report validation';
  const now = new Date().toISOString();
  const report = { schemaVersion: 1, appVersion: '0.3.4', buildVersion: '7', platform: 'android', osVersion: '34', generatedAt: now,
    entries: [{ id: randomBytes(16).toString('hex'), at: now, level: 'error', category: 'sync', code: 'NETWORK', fatal: false,
      appVersion: '0.3.4', buildVersion: '7', frames: [{ file: 'DormContext.tsx', line: 1, column: 1 }] }] };
  const first = await rpc(clients[0], 'submit_diagnostic_report', { p_report: report });
  check(uuid(first?.reportId), 'valid diagnostics must return a report UUID');
  const duplicate = await rpc(clients[0], 'submit_diagnostic_report', { p_report: report });
  check(duplicate.reportId === first.reportId, 'identical report upload must be idempotent');
  await expectDenied(clients[0].rpc('submit_diagnostic_report', { p_report: { ...report, pin: 'not-a-real-pin' } }), '22023', 'unexpected report fields must reject');
  const badEntry = structuredClone(report); badEntry.entries[0].message = 'synthetic rejected free text';
  await expectDenied(clients[0].rpc('submit_diagnostic_report', { p_report: badEntry }), '22023', 'raw error messages must reject');

  phase = 'device registration authorization';
  const installationId = randomUUID();
  const registration = { p_dorm_id: leader.dorm.id, p_member_id: leader.member.id, p_installation_id: installationId,
    p_registration_id: `synthetic_no_device_${run}`, p_app_version: '0.3.4' };
  const registered = await rpc(clients[0], 'register_push_installation', registration);
  check(registered.installationId === installationId && registered.bindingEpoch === 1, 'new synthetic installation must bind once');
  const registeredAgain = await rpc(clients[0], 'register_push_installation', registration);
  check(registeredAgain.bindingEpoch === registered.bindingEpoch, 'identical installation registration must be idempotent');
  await expectDenied(clients[1].rpc('register_push_installation', { ...registration, p_installation_id: randomUUID() }), '42501', 'another member cannot bind this identity');
  await rpc(clients[0], 'unregister_push_installation', { p_installation_id: installationId });
  await rpc(clients[0], 'unregister_push_installation', { p_installation_id: installationId });
  await expectDenied(clients[0].rpc('claim_push_notifications', { p_limit: 1 }), '42501', 'authenticated clients cannot run push delivery');
  phase = 'complete';
}

const deadline = setTimeout(() => { abort.abort(); rejectEvent?.(new SmokeFailure('acceptance deadline exceeded', 'TIMEOUT')); }, 110000);
const hardStop = setTimeout(() => { console.error('FAIL acceptance exceeded 120 seconds; synthetic cleanup IDs are saved.'); process.exit(1); }, 120000);
hardStop.unref();
(async () => {
  try {
    await acceptance();
    console.log('PASS cloud notifications: 4 independent identities; personal RLS; Realtime; read state; actor alerts; direct approvals; idempotent completion; device RPCs; diagnostic upload and validation.');
    console.log('Push provider delivery and OEM background reception were not exercised.');
  } catch (error) {
    console.error(`FAIL phase=${phase}; ${error instanceof SmokeFailure ? error.message : 'unexpected failure'}; code=${safeCode(error)}. Server response bodies and credentials are suppressed.`);
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline); clearTimeout(subscriptionTimer); clearTimeout(eventTimer);
    cleaningUp = true;
    const cleanupResults = await Promise.allSettled(clients.map(async client => {
      const results = await Promise.allSettled([client.removeAllChannels(), client.auth.signOut({ scope: 'local' })]);
      if (results.some(result => result.status === 'rejected') || results[1].value?.error) throw new SmokeFailure('session cleanup incomplete');
    }));
    if (cleanupResults.some(result => result.status === 'rejected')) console.warn('Some synthetic sessions could not be signed out; administrator fixture cleanup remains required.');
    clearTimeout(hardStop);
    console.log(`Synthetic fixture cleanup manifest: ${manifestPath}`);
  }
})();
