// Real project smoke test. Creates a clearly named test dorm and three test identities.
// Run explicitly: node --env-file=.env.local scripts/verify-cloud.cjs --create-test-data
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const { randomInt } = require('node:crypto');
const testPin = String(randomInt(100000, 1000000));
const deadline = setTimeout(() => { console.error('Cloud acceptance exceeded 120 seconds'); process.exit(1); }, 120000);
deadline.unref();
if (!process.argv.includes('--create-test-data')) {
  throw new Error('This writes synthetic test data. Pass --create-test-data to run against your configured project.');
}
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Missing public Supabase configuration');
const clients = Array.from({ length: 3 }, () => createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (input, options) => fetch(input, { ...options, signal: AbortSignal.timeout(15000) }) },
}));
async function rpc(client, name, args) {
  const result = await client.rpc(name, args);
  if (result.error) throw new Error(`${name}: ${result.error.message}`);
  if (result.data?.error) throw new Error(result.data.error);
  return result.data;
}
(async () => {
  let realtimeTimer;
  try {
    for (const client of clients) {
      const result = await client.auth.signInAnonymously();
      if (result.error) throw result.error;
    }
    console.log('PASS anonymous authentication on three independent clients');
    const leader = await rpc(clients[0], 'join_or_create_dorm', {
      p_dorm_name: `云端连接验收（测试）${new Date().toISOString()}`, p_dorm_code: '',
      p_member_name: '验收舍长', p_pin: testPin, p_is_creating: true,
    });
    const identities = [leader];
    for (let i = 1; i < 3; i++) identities.push(await rpc(clients[i], 'join_or_create_dorm', {
      p_dorm_name: '', p_dorm_code: leader.dorm.code, p_member_name: `验收室友${i}`,
      p_pin: testPin, p_is_creating: false,
    }));
    const details = await rpc(clients[0], 'get_dorm_details', { p_dorm_id: leader.dorm.id });
    assert.equal(details.members.length, 3);
    assert.ok(!JSON.stringify(details.members).includes('pinCode'));
    assert.equal(details.tasks.length, 0, 'New cloud dorm must not contain preset tasks');
    const task = await rpc(clients[0], 'create_cleaning_task', { p_dorm_id: leader.dorm.id, p_actor_id: leader.member.id, p_title: '云端验收任务', p_description: '', p_member_ids: identities.map(item => item.member.id) });
    console.log('PASS cloud dorm creation, invitation joining and PIN-free member payloads');
    const visible = await clients[2].from('tasks').select('id').eq('id', task.id).single();
    assert.equal(visible.error, null);
    assert.equal(visible.data.id, task.id);
    const channel = clients[2].channel(`acceptance-${Date.now()}`, {
      config: { postgres_changes_options: { wait: true, timeout: 15000 } },
    })
      .on('system', {}, (payload) => console.log(`Realtime system: ${payload.status} ${payload.message}`))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tasks', filter: `dorm_id=eq.${leader.dorm.id}` },
        (payload) => { if (payload.new.id === task.id && payload.new.status === 'VOTING') resolveChange?.(); });
    let resolveChange;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Realtime subscription timed out')), 20000);
      channel.subscribe((status, error) => {
        if (status === 'SUBSCRIBED') { clearTimeout(timer); resolve(); }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          clearTimeout(timer); reject(new Error(`Realtime subscription failed: ${status}${error?.message ? ` (${error.message})` : ''}`));
        }
      });
    });
    console.log('PASS authenticated Realtime subscription');
    // Start the event deadline only after subscription succeeds, and attach both
    // failures immediately so a slow RPC cannot cause an unhandled rejection.
    const change = new Promise((resolve, reject) => {
      resolveChange = resolve;
      realtimeTimer = setTimeout(() => reject(new Error('Realtime task event timed out')), 20000);
    });
    const [poll] = await Promise.all([
      rpc(clients[1], 'create_cleaning_poll', {
        p_dorm_id: leader.dorm.id, p_task_id: task.id, p_actor_id: identities[1].member.id, p_reason: '联机验收测试',
      }),
      change,
    ]);
    assert.equal(poll.status, 'ACTIVE');
    clearTimeout(realtimeTimer);
    console.log('PASS Realtime delivers a voting update to another authenticated client');
    const voted = await rpc(clients[2], 'cast_cleaning_vote', {
      p_poll_id: poll.id, p_actor_id: identities[2].member.id, p_decision: 'AGREE',
    });
    assert.equal(voted.task.status, 'PENDING_CLEAN');
    const cleaned = await rpc(clients[0], 'complete_cleaning', {
      p_task_id: task.id, p_actor_id: leader.member.id, p_note: '云端自动验收完成',
    });
    assert.equal(cleaned.status, 'CLEAN');
    assert.equal(cleaned.currentRosterIndex, 1);
    const duplicate = await clients[0].rpc('complete_cleaning', {
      p_task_id: task.id, p_actor_id: leader.member.id, p_note: '重复请求应拒绝',
    });
    assert.equal(duplicate.error?.code, 'P0001');
    assert.match(duplicate.error.message, /已确认完成/);
    const final = await rpc(clients[2], 'get_dorm_details', { p_dorm_id: leader.dorm.id });
    assert.equal(final.logs.length, 1);
    const denied = await clients[2].from('tasks').update({ status: 'CLEAN' }).eq('id', task.id);
    assert.equal(denied.error?.code, '42501');
    console.log('PASS cross-client voting, completion, persisted history and duplicate/direct-write protection');
    console.log('Cloud acceptance passed. Synthetic test dorm remains in the database; no existing data was changed.');
  } finally {
    clearTimeout(realtimeTimer);
    await Promise.all(clients.map((client) => client.removeAllChannels()));
    clearTimeout(deadline);
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
