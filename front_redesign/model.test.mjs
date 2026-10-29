import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDemo, actor, assignee, nextAssignee, switchActor, startPoll,
  vote, resolvePoll, complete, addTask, reorder, expirePolls, validateSnapshot,
} from './model.mjs';

test('demo data is internally consistent and covers all three task states', () => {
  const state = createDemo();
  assert.equal(actor(state).name, '小李');
  assert.equal(state.logs.length, 6);
  assert.deepEqual(state.tasks.map((task) => task.status), ['PENDING_CLEAN', 'VOTING', 'CLEAN']);
  assert.equal(assignee(state, state.tasks[0]).name, '小李');
  assert.equal(nextAssignee(state, state.tasks[0]).name, '阿强');
  for (const log of state.logs) {
    assert.equal(state.members.find(({ id }) => id === log.memberId).name, log.memberName);
    assert.equal(state.tasks.find(({ id }) => id === log.taskId).title, log.taskTitle);
  }
  for (const task of state.tasks) {
    const latest = state.logs.find((log) => log.taskId === task.id);
    assert.equal(task.lastCleanedAt, latest.cleanedAt);
    assert.equal(task.lastCleanedByName, latest.memberName);
  }
});

test('half of the frozen electorate passes a poll and completes only once', () => {
  const state = createDemo();
  const task = state.tasks[1];
  assert.equal(task.poll.threshold, 2);
  assert.equal(vote(state, task.id, 'AGREE').status, 'PENDING_CLEAN');
  assert.throws(() => complete(state, task.id), /只有当班/);
  switchActor(state, 'm-3');
  const before = state.logs.length;
  complete(state, task.id, '拖好了');
  assert.equal(state.logs.length, before + 1);
  assert.equal(state.logs[0].memberId, 'm-3');
  assert.equal(assignee(state, task).id, 'm-4');
  assert.throws(() => complete(state, task.id), /已经完成/);
  assert.equal(state.logs.length, before + 1);
  assert.equal(assignee(state, task).id, 'm-4');
});

test('leader confirmation credits the actual assignee', () => {
  const state = createDemo();
  switchActor(state, 'm-1');
  complete(state, 'task-balcony');
  assert.equal(state.logs[0].memberId, 'm-2');
  assert.match(state.logs[0].note, /老王.*代确认/);
  assert.equal(state.tasks[0].lastCleanedByName, '小李');
});

test('ordinary member can change a decision without adding another vote', () => {
  const state = createDemo();
  const task = state.tasks[2];
  startPoll(state, task.id, '地面需要拖洗');
  assert.equal(task.poll.votes.length, 1);
  vote(state, task.id, 'DISAGREE');
  assert.equal(task.poll.votes.length, 1);
  assert.equal(task.poll.votes[0].decision, 'DISAGREE');
  vote(state, task.id, 'DISAGREE');
  assert.equal(task.poll.votes.length, 1);
  vote(state, task.id, 'AGREE');
  assert.equal(task.status, 'VOTING');
  switchActor(state, 'm-3');
  vote(state, task.id, 'AGREE');
  assert.equal(task.status, 'PENDING_CLEAN');
});

test('enough opposing votes close the poll without advancing the roster', () => {
  const state = createDemo();
  const task = state.tasks[1];
  for (const id of ['m-2', 'm-3', 'm-4']) {
    switchActor(state, id);
    vote(state, task.id, 'DISAGREE');
  }
  assert.equal(task.status, 'CLEAN');
  assert.equal(task.poll, null);
  assert.equal(task.index, 2);
});

test('leader start, approval, and closure respect role checks', () => {
  const state = createDemo();
  assert.throws(() => resolvePoll(state, 'task-bathroom', false), /只有舍长/);
  switchActor(state, 'm-1');
  resolvePoll(state, 'task-bathroom', false);
  assert.equal(state.tasks[1].status, 'CLEAN');
  startPoll(state, 'task-floor');
  assert.equal(state.tasks[2].status, 'PENDING_CLEAN');
  switchActor(state, 'm-4');
  startPoll(state, 'task-bathroom');
  switchActor(state, 'm-1');
  vote(state, 'task-bathroom', 'AGREE');
  assert.equal(state.tasks[1].status, 'PENDING_CLEAN');
});

test('poll eligibility and threshold stay frozen after a member joins', () => {
  const state = createDemo();
  const task = state.tasks[1];
  state.members.push({ id: 'm-new', name: '新室友', role: 'MEMBER', tone: 'rose' });
  switchActor(state, 'm-new');
  assert.equal(task.poll.threshold, 2);
  assert.equal(task.poll.eligibleIds.length, 4);
  assert.throws(() => vote(state, task.id, 'AGREE'), /发起后加入/);
  assert.equal(task.poll.votes.length, 1);
});

test('expired polls return to CLEAN and keep their assignee', () => {
  const now = new Date();
  const state = createDemo(now);
  const task = state.tasks[1];
  const expires = new Date(task.poll.expiresAt);
  assert.deepEqual(expirePolls(state, new Date(expires.getTime() - 1)), []);
  assert.deepEqual(expirePolls(state, expires), [task.id]);
  assert.equal(task.status, 'CLEAN');
  assert.equal(task.index, 2);
  assert.equal(task.poll, null);
});

test('only leader can add and reorder; reordering keeps the actual assignee', () => {
  const state = createDemo();
  assert.throws(() => addTask(state, '垃圾桶'), /只有舍长/);
  assert.throws(() => reorder(state, 'task-floor', ['m-4', 'm-3', 'm-2', 'm-1']), /只有舍长/);
  switchActor(state, 'm-1');
  const task = addTask(state, '  垃圾桶  ', '  换好垃圾袋  ');
  assert.equal(task.title, '垃圾桶');
  assert.equal(task.description, '换好垃圾袋');
  assert.equal(task.roster.length, 4);
  reorder(state, task.id, ['m-4', 'm-3', 'm-2', 'm-1']);
  assert.equal(task.index, 3);
  assert.equal(assignee(state, task).id, 'm-1');
  assert.throws(() => reorder(state, task.id, ['m-1', 'm-1', 'm-2', 'm-3']), /全部室友/);
  assert.throws(() => reorder(state, 'task-balcony', ['m-1', 'm-2', 'm-3', 'm-4']), /进行中/);
  assert.throws(() => addTask(state, '   '), /请输入/);
});

test('two-person poll passes with the initiator vote and actor switching is demo-only', () => {
  const state = createDemo();
  state.members = state.members.slice(0, 2);
  state.tasks[2].roster = ['m-1', 'm-2'];
  startPoll(state, 'task-floor');
  assert.equal(state.tasks[2].status, 'PENDING_CLEAN');
  state.dorm.id = 'my-real-dorm';
  assert.throws(() => switchActor(state, 'm-1'), /只有演示/);
});

test('snapshot validation accepts real demo states and does not mutate input', () => {
  const state = createDemo();
  const serialized = JSON.stringify(state);
  assert.equal(validateSnapshot(state), true);
  assert.equal(JSON.stringify(state), serialized);
  complete(state, 'task-balcony');
  vote(state, 'task-bathroom', 'AGREE');
  assert.equal(validateSnapshot(state), true);
  switchActor(state, 'm-1');
  addTask(state, '垃圾桶');
  assert.equal(validateSnapshot(state), true);
  assert.equal(validateSnapshot({ ...state, tasks: [], logs: [] }), true);
});

test('snapshot validation rejects corrupt nested fields rather than allowing a blank render', () => {
  const mutations = [
    (s) => { s.version = 2; },
    (s) => { s.dorm = null; },
    (s) => { s.dorm.code = 60201; },
    (s) => { s.members = []; },
    (s) => { s.members[0].id = s.members[1].id; },
    (s) => { s.members[0].name = null; },
    (s) => { s.members[0].role = 'ADMIN'; },
    (s) => { s.members[0].tone = 'missing'; },
    (s) => { s.currentMemberId = 'not-a-member'; },
    (s) => { s.tasks[0] = null; },
    (s) => { s.tasks[0].id = s.tasks[1].id; },
    (s) => { s.tasks[0].title = ''; },
    (s) => { s.tasks[0].description = {}; },
    (s) => { s.tasks[0].status = 'unknown'; },
    (s) => { s.tasks[0].roster = []; },
    (s) => { s.tasks[0].roster[0] = 'not-a-member'; },
    (s) => { s.tasks[0].roster[0] = s.tasks[0].roster[1]; },
    (s) => { s.tasks[0].index = -1; },
    (s) => { s.tasks[0].index = 0.5; },
    (s) => { s.tasks[0].index = s.tasks[0].roster.length; },
    (s) => { s.tasks[0].lastCleanedAt = 'yesterday'; },
    (s) => { s.tasks[0].lastCleanedByName = {}; },
    (s) => { s.tasks[0].poll = {}; },
    (s) => { s.tasks[1].poll = null; },
    (s) => { s.tasks[1].poll.initiatorId = 'not-a-member'; },
    (s) => { s.tasks[1].poll.reason = 0; },
    (s) => { s.tasks[1].poll.createdAt = 'not-a-date'; },
    (s) => { s.tasks[1].poll.expiresAt = s.tasks[1].poll.createdAt; },
    (s) => { s.tasks[1].poll.eligibleIds = ['m-4', 'm-4']; },
    (s) => { s.tasks[1].poll.eligibleIds = ['unknown']; },
    (s) => { s.tasks[1].poll.threshold = 0; },
    (s) => { s.tasks[1].poll.threshold = 4; },
    (s) => { s.tasks[1].poll.votes = [{}]; },
    (s) => { s.tasks[1].poll.votes[0].decision = 'YES'; },
    (s) => { s.tasks[1].poll.votes.push({ ...s.tasks[1].poll.votes[0] }); },
    (s) => { s.tasks[1].poll.votes.push({ memberId: 'm-2', decision: 'AGREE' }); },
    (s) => { s.tasks[1].poll.votes = [{ memberId: 'm-1', decision: 'AGREE' }]; },
    (s) => { s.logs[0] = null; },
    (s) => { s.logs[0].taskId = 'unknown'; },
    (s) => { s.logs[0].memberId = 'unknown'; },
    (s) => { s.logs[0].memberName = null; },
    (s) => { s.logs[0].cleanedAt = 'bad-date'; },
    (s) => { s.logs[0].note = []; },
    (s) => { s.logs[0].id = s.logs[1].id; },
  ];
  for (const mutate of mutations) {
    const state = createDemo();
    mutate(state);
    assert.equal(validateSnapshot(state), false, mutate.toString());
  }
  for (const input of [null, undefined, [], 2, 'invalid']) assert.equal(validateSnapshot(input), false);
});
