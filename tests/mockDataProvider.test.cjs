const test = require('node:test');
const assert = require('node:assert/strict');
const { MockDataProvider } = require('../src/api/mockDataProviderCore.ts');

class MemoryStorage {
  value = null;
  fail = false;
  gate = null;
  async getItem() { return this.value; }
  async setItem(_key, value) {
    if (this.fail) throw new Error('disk full');
    if (this.gate) {
      const gate = this.gate;
      this.gate = null;
      gate.started();
      await gate.wait;
    }
    this.value = value;
  }
  pauseNextWrite() {
    let started, release;
    const signal = new Promise((resolve) => { started = resolve; });
    const wait = new Promise((resolve) => { release = resolve; });
    this.gate = { started, wait };
    return { signal, release };
  }
}

function setup() {
  const storage = new MemoryStorage();
  let now = Date.parse('2026-10-28T12:00:00Z');
  const provider = new MockDataProvider({ storage, now: () => now });
  return { provider, storage, advance: (milliseconds) => { now += milliseconds; }, restart: () => new MockDataProvider({ storage, now: () => now }) };
}

const demo = (provider, memberId = 'm-1') => provider.switchDemoMember('dorm-602', memberId);
const details = (provider) => provider.getDormDetails('dorm-602');
const dirty = (provider, initiatorId = 'm-2') => provider.createPoll({ dormId: 'dorm-602', taskId: 'task-toilet', initiatorId });
const create = (provider, code, name = '舍长', pin = '5678') => provider.joinOrCreateDorm({ dormName: code, dormCode: code, memberName: name, pinCode: pin, isCreating: true });
const join = (provider, code, name, pin = '1234') => provider.joinOrCreateDorm({ dormCode: code, memberName: name, pinCode: pin, isCreating: false });

test('multiple local dorms and non-default PINs survive restart without exposing PINs', async () => {
  const { provider, storage, restart } = setup();
  const first = await create(provider, 'ROOM01');
  const roommate = await join(provider, 'ROOM01', '小明', '6789');
  const second = await create(provider, 'ROOM02', '舍长', '9876');
  assert.notEqual(first.dorm.id, second.dorm.id);
  assert.equal(JSON.parse(storage.value).version, 1);
  assert.equal('pinCode' in first.member, false);
  const recovered = restart();
  assert.equal((await recovered.restoreSession({ dormId: first.dorm.id, memberId: first.member.id })).member.id, first.member.id);
  const saved = await recovered.getDormDetails(first.dorm.id);
  assert.equal(saved.members.length, 2);
  assert.equal(saved.members.some((member) => 'pinCode' in member), false);
  assert.equal((await join(recovered, 'room01', '小明', '6789')).member.id, roommate.member.id);
  await assert.rejects(join(recovered, 'ROOM01', '小明', '1234'), /PIN/);
  await demo(recovered);
  assert.equal((await details(recovered)).members.length, 4);
});

test('unknown or duplicate invite codes and invalid PINs do not alter saved data', async () => {
  const { provider, storage } = setup();
  await demo(provider);
  const before = storage.value;
  await assert.rejects(join(provider, 'MISSING', '小明'), /邀请码/);
  await assert.rejects(create(provider, '60201'), /已存在/);
  await assert.rejects(join(provider, '60201', '小李', '0000'), /PIN/);
  await assert.rejects(create(provider, 'ROOM01', '舍长', 'bad!'), /4–6 位数字/);
  assert.equal(storage.value, before);
});

test('returned dorm, roster, poll and member snapshots cannot mutate engine state', async () => {
  const { provider, restart } = setup();
  const session = await demo(provider, 'm-2');
  session.member.role = 'LEADER';
  session.dorm.name = '篡改';
  const poll = await dirty(provider);
  poll.votes.length = 0;
  poll.status = 'APPROVED';
  const snapshot = await details(provider);
  snapshot.tasks[0].rosters[0].memberName = '篡改';
  snapshot.tasks[0].activePoll.votes[0].decision = 'DISAGREE';
  snapshot.members[0].name = '篡改';
  const latest = await details(provider);
  assert.equal(latest.dorm.name, '602 神仙居');
  assert.equal(latest.members[1].role, 'MEMBER');
  assert.equal(latest.tasks[0].rosters[0].memberName, '老王 (舍长)');
  assert.equal(latest.tasks[0].activePoll.votes[0].decision, 'AGREE');
  const recovered = restart();
  await demo(recovered, 'm-2');
  assert.deepEqual(await details(recovered), latest);
});

test('only the logged-in member may act and only the leader may manage tasks', async () => {
  const { provider } = setup();
  await demo(provider, 'm-2');
  await assert.rejects(dirty(provider, 'm-1'), /当前登录身份/);
  await assert.rejects(provider.createTask({ dormId: 'dorm-602', title: '倒垃圾', description: '', rosterMemberIds: ['m-2'], actorId: 'm-2' }), /只有舍长/);
  const poll = await dirty(provider);
  await assert.rejects(provider.castVote({ pollId: poll.id, memberId: 'm-3', decision: 'AGREE' }), /当前登录身份/);
  await assert.rejects(provider.leaderForceResolvePoll({ pollId: poll.id, leaderId: 'm-2', approve: true }), /只有舍长/);
  const other = await create(provider, 'OTHER1');
  await assert.rejects(provider.getDormDetails('dorm-602'), /当前登录身份/);
  await assert.rejects(provider.switchDemoMember(other.dorm.id, other.member.id), /预置演示/);
  await provider.logout();
  await assert.rejects(provider.getDormDetails(other.dorm.id), /当前登录身份/);
  assert.equal(await provider.restoreSession({ dormId: other.dorm.id, memberId: 'nonexistent' }), null);
});

test('leader initiation immediately approves; only the responsible member can complete once', async () => {
  const { provider, restart } = setup();
  await demo(provider);
  const poll = await dirty(provider, 'm-1');
  assert.equal(poll.status, 'APPROVED');
  assert.equal((await details(provider)).tasks[0].status, 'PENDING_CLEAN');
  await demo(provider, 'm-3');
  await assert.rejects(provider.completeCleaning({ taskId: 'task-toilet', memberId: 'm-3' }), /只有当前责任人或舍长/);
  await demo(provider, 'm-2');
  const attempts = await Promise.allSettled([
    provider.completeCleaning({ taskId: 'task-toilet', memberId: 'm-2', note: '已经刷洗' }),
    provider.completeCleaning({ taskId: 'task-toilet', memberId: 'm-2' }),
  ]);
  assert.deepEqual(attempts.map((item) => item.status), ['fulfilled', 'rejected']);
  const saved = await details(provider);
  assert.equal(saved.logs.length, 1);
  assert.equal(saved.logs[0].note, '已经刷洗');
  assert.equal(saved.tasks[0].status, 'CLEAN');
  assert.equal(saved.tasks[0].rosters[saved.tasks[0].currentRosterIndex].memberId, 'm-3');
  const recovered = restart();
  await demo(recovered, 'm-2');
  assert.deepEqual(await details(recovered), saved);
});

test('concurrent duplicate polls are serialized and cannot overwrite the active poll', async () => {
  const { provider } = setup();
  await demo(provider, 'm-2');
  const attempts = await Promise.allSettled([dirty(provider), dirty(provider)]);
  assert.deepEqual(attempts.map((item) => item.status), ['fulfilled', 'rejected']);
  const task = (await details(provider)).tasks[0];
  assert.equal(task.status, 'VOTING');
  assert.equal(task.activePoll.id, attempts[0].value.id);
});

test('concurrent independent writes have unique IDs and both survive restart', async () => {
  const { provider, restart } = setup();
  await demo(provider);
  const tasks = await Promise.all(['倒垃圾', '拖地'].map((title) => provider.createTask({ dormId: 'dorm-602', title, description: '', rosterMemberIds: ['m-1', 'm-2'], actorId: 'm-1' })));
  assert.notEqual(tasks[0].id, tasks[1].id);
  const recovered = restart();
  await demo(recovered);
  assert.equal((await details(recovered)).tasks.length, 4);
});

test('writes become visible and notify listeners only after storage succeeds', async () => {
  const { provider, storage } = setup();
  await demo(provider, 'm-2');
  let notified = 0;
  const observedStatuses = [];
  provider.subscribeToChanges('dorm-602', () => {
    notified++;
    observedStatuses.push(JSON.parse(storage.value).dorms['dorm-602'].tasks[0].status);
  });
  const gate = storage.pauseNextWrite();
  const pending = dirty(provider);
  await gate.signal;
  assert.equal(notified, 0);
  assert.equal(JSON.parse(storage.value).dorms['dorm-602'].tasks[0].status, 'CLEAN');
  const queuedRead = details(provider);
  gate.release();
  await pending;
  assert.equal(notified, 1);
  assert.deepEqual(observedStatuses, ['VOTING']);
  assert.equal((await queuedRead).tasks[0].status, 'VOTING');
});

test('changing a vote updates one ballot and enough opposing votes reject the poll', async () => {
  const { provider } = setup();
  await demo(provider, 'm-2');
  const poll = await dirty(provider);
  const repeated = await provider.castVote({ pollId: poll.id, memberId: 'm-2', decision: 'AGREE' });
  assert.equal(repeated.poll.agreeCount, 1);
  assert.equal(repeated.poll.votes.length, 1);
  const changed = await provider.castVote({ pollId: poll.id, memberId: 'm-2', decision: 'DISAGREE' });
  assert.equal(changed.poll.agreeCount, 0);
  assert.equal(changed.poll.disagreeCount, 1);
  assert.equal(changed.poll.votes.length, 1);
  await demo(provider, 'm-3');
  await provider.castVote({ pollId: poll.id, memberId: 'm-3', decision: 'DISAGREE' });
  await demo(provider, 'm-4');
  const rejected = await provider.castVote({ pollId: poll.id, memberId: 'm-4', decision: 'DISAGREE' });
  assert.equal(rejected.poll.status, 'REJECTED');
  assert.equal(rejected.task.status, 'CLEAN');
  await assert.rejects(provider.castVote({ pollId: poll.id, memberId: 'm-4', decision: 'AGREE' }), /已结束/);
});

test('a failed dorm creation cannot replace the previous session or erase existing dorms', async () => {
  const { provider, storage } = setup();
  await demo(provider, 'm-2');
  const before = storage.value;
  storage.fail = true;
  await assert.rejects(create(provider, 'ROOM01'), /disk full/);
  assert.equal(storage.value, before);
  assert.equal((await details(provider)).members[1].id, 'm-2');
  storage.fail = false;
  await dirty(provider);
  assert.equal((await details(provider)).tasks[0].activePoll.initiatorId, 'm-2');
});

test('failed persistence rolls back all business changes and later operations still succeed', async () => {
  const { provider, storage } = setup();
  await demo(provider, 'm-2');
  const before = await details(provider);
  const saved = storage.value;
  let notified = 0;
  provider.subscribeToChanges('dorm-602', () => { notified++; });
  storage.fail = true;
  await assert.rejects(dirty(provider), /disk full/);
  assert.deepEqual(await details(provider), before);
  assert.equal(storage.value, saved);
  assert.equal(notified, 0);
  storage.fail = false;
  await dirty(provider);
  assert.equal(notified, 1);
});

test('leader subsets immediately reassign clean, voting and pending tasks without changing votes or old history', async () => {
  const { provider } = setup();
  await demo(provider);
  const order = ['m-4', 'm-3', 'm-2', 'm-1'];
  await provider.updateTaskRoster('task-toilet', order, 'm-1');
  const task = (await details(provider)).tasks[0];
  assert.equal(task.currentRosterIndex, 0);
  assert.equal(task.rosters[task.currentRosterIndex].memberId, 'm-4');
  await demo(provider, 'm-2');
  const poll = await dirty(provider);
  await demo(provider);
  await provider.updateTaskRoster('task-toilet', ['m-3'], 'm-1');
  const changed = (await details(provider)).tasks[0].activePoll;
  assert.equal(changed.targetMemberId, 'm-3');
  assert.equal(changed.threshold, poll.threshold);
  assert.deepEqual(changed.eligibleMemberIds, poll.eligibleMemberIds);
  assert.equal(changed.agreeCount, 1);
  await provider.leaderForceResolvePoll({ pollId: poll.id, leaderId: 'm-1', approve: true });
  await provider.updateTaskRoster('task-toilet', ['m-2', 'm-1'], 'm-1');
  await demo(provider, 'm-3');
  await assert.rejects(provider.completeCleaning({ taskId: 'task-toilet', memberId: 'm-3' }), /只有当前/);
  await demo(provider);
  await provider.completeCleaning({ taskId: 'task-toilet', memberId: 'm-1' });
  await provider.updateTaskRoster('task-toilet', ['m-4'], 'm-1');
  const done = await details(provider);
  assert.equal(done.logs.length, 1);assert.equal(done.logs[0].memberId, 'm-2');
  await assert.rejects(provider.updateTaskRoster('task-toilet', [], 'm-1'), /至少/);
});

test('a vote expires at 24 hours, persists that result and cannot be reopened by a late vote', async () => {
  const { provider, advance, restart } = setup();
  await demo(provider, 'm-2');
  const poll = await dirty(provider);
  advance(24 * 60 * 60 * 1000 - 1);
  assert.equal((await details(provider)).tasks[0].status, 'VOTING');
  advance(1);
  const expired = (await details(provider)).tasks[0];
  assert.equal(expired.status, 'CLEAN');
  assert.equal(expired.activePoll, undefined);
  await assert.rejects(provider.castVote({ pollId: poll.id, memberId: 'm-2', decision: 'AGREE' }), /已结束或已超时/);
  const recovered = restart();
  await demo(recovered, 'm-2');
  assert.equal((await details(recovered)).tasks[0].status, 'CLEAN');
  assert.notEqual((await dirty(recovered)).id, poll.id);
});

test('new members cannot change an existing vote or automatically join its task roster', async () => {
  const { provider, restart } = setup();
  await demo(provider, 'm-2');
  const poll = await dirty(provider);
  const newcomer = await join(provider, '60201', '新室友', '2468');
  const waiting = (await details(provider)).tasks[0];
  assert.equal(waiting.rosters.length, 4);
  assert.equal(waiting.activePoll.threshold, 2);
  assert.deepEqual(waiting.activePoll.eligibleMemberIds, ['m-1', 'm-2', 'm-3', 'm-4']);
  assert.equal(Date.parse(waiting.activePoll.expiresAt) - Date.parse(waiting.activePoll.createdAt), 24 * 60 * 60 * 1000);
  await assert.rejects(provider.castVote({ pollId: poll.id, memberId: newcomer.member.id, decision: 'AGREE' }), /入舍前发起/);
  await demo(provider, 'm-3');
  await provider.castVote({ pollId: poll.id, memberId: 'm-3', decision: 'AGREE' });
  await demo(provider, 'm-2');
  await provider.completeCleaning({ taskId: 'task-toilet', memberId: 'm-2' });
  const task = (await details(provider)).tasks[0];
  assert.equal(task.rosters.length, 4);
  assert.ok(!task.rosters.some(r => r.memberId === newcomer.member.id));
  assert.equal(task.rosters[task.currentRosterIndex].memberId, 'm-3');
  const recovered = restart();
  await demo(recovered);
  assert.equal((await details(recovered)).tasks[0].rosters.length, 4);
});

test('leader rejection and timeout keep the manually selected participants', async () => {
  for (const expire of [false, true]) {
    const { provider, advance } = setup();
    await demo(provider, 'm-2');
    const poll = await dirty(provider);
    const newcomer = await join(provider, '60201', '新室友');
    await demo(provider);
    if (expire) advance(24 * 60 * 60 * 1000);
    else await provider.leaderForceResolvePoll({ pollId: poll.id, leaderId: 'm-1', approve: false });
    const task = (await details(provider)).tasks[0];
    assert.equal(task.status, 'CLEAN');
    assert.equal(task.rosters.length, 4);
    assert.ok(!task.rosters.some(r => r.memberId === newcomer.member.id));
    assert.equal(task.rosters[task.currentRosterIndex].memberId, 'm-2');
  }
});

test('single-participant tasks keep that participant after another roommate joins', async () => {
  const { provider } = setup();
  const leader = await create(provider, 'ROOM01');
  const task = await provider.createTask({ dormId: leader.dorm.id, title: '自己添加的任务', description: '', rosterMemberIds: [leader.member.id], actorId: leader.member.id });
  const poll = await provider.createPoll({ dormId: leader.dorm.id, taskId: task.id, initiatorId: leader.member.id });
  assert.equal(poll.status, 'APPROVED');
  const newcomer = await join(provider, 'ROOM01', '新室友');
  await join(provider, 'ROOM01', '舍长', '5678');
  const finished = await provider.completeCleaning({ taskId: task.id, memberId: leader.member.id });
  assert.equal(finished.rosters.length, 1);
  assert.equal(finished.rosters[finished.currentRosterIndex].memberId, leader.member.id);
});

test('corrupt or unsupported saved data is reported without overwriting it', async () => {
  for (const value of ['broken-json', JSON.stringify({ version: 99, nextId: 1, dorms: {} })]) {
    const storage = new MemoryStorage();
    storage.value = value;
    const provider = new MockDataProvider({ storage });
    await assert.rejects(demo(provider), /损坏或版本不兼容/);
    assert.equal(storage.value, value);
  }
});

test('four, five and six digit PINs are accepted and seven digits are rejected', async () => {
  const { provider, restart } = setup();
  for (const pin of ['1234', '12345', '123456']) {
    const created = await create(provider, `PIN${pin.length}`, '舍长', pin);
    const recovered = restart();
    const loggedIn = await join(recovered, created.dorm.code, '舍长', pin);
    assert.equal(loggedIn.member.id, created.member.id);
    assert.equal('pinCode' in loggedIn.member, false);
  }
  await assert.rejects(create(provider, 'PIN7', '舍长', '1234567'), /4–6 位数字/);
});

test('leader may confirm for the responsible member while credit and rotation stay with that member', async () => {
  const { provider, restart } = setup();
  await demo(provider, 'm-1');
  await dirty(provider, 'm-1');
  const completed = await provider.completeCleaning({ taskId: 'task-toilet', memberId: 'm-1', note: '已核实打扫完成' });
  const state = await details(provider);
  assert.equal(completed.status, 'CLEAN');
  assert.equal(completed.lastCleanedByName, '小李');
  assert.equal(completed.rosters[completed.currentRosterIndex].memberId, 'm-3');
  assert.equal(state.logs.length, 1);
  assert.equal(state.logs[0].memberId, 'm-2');
  assert.equal(state.logs[0].memberName, '小李');
  assert.match(state.logs[0].note, /已核实打扫完成.*老王.*代确认/);
  await assert.rejects(provider.completeCleaning({ taskId: 'task-toilet', memberId: 'm-1' }), /重复打卡/);
  const recovered = restart();
  await demo(recovered);
  assert.deepEqual(await details(recovered), state);
});

 test('new dorms start empty; explicitly created tasks survive restart and demo tasks remain', async () => {
  const { provider, restart } = setup();
  const leader = await create(provider, 'EMPTY1');
  assert.equal((await provider.getDormDetails(leader.dorm.id)).tasks.length, 0);
  const task = await provider.createTask({ dormId: leader.dorm.id, title: '倒垃圾', description: '', rosterMemberIds: [leader.member.id], actorId: leader.member.id });
  const recovered = restart();
  await recovered.restoreSession({ dormId: leader.dorm.id, memberId: leader.member.id });
  assert.equal((await recovered.getDormDetails(leader.dorm.id)).tasks[0].id, task.id);
  await demo(recovered);
  assert.equal((await details(recovered)).tasks.length, 2);
});
