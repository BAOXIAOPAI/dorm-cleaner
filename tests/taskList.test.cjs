const test = require('node:test');
const assert = require('node:assert/strict');
const { taskPriority } = require('../src/utils/taskList.ts');
test('tasks needing my action sort first without changing tasks or roster responsibility', () => {
  const make = (id, status, memberId = 'other', poll) => ({ id, status, rosters: [{ memberId }], currentRosterIndex: 0, activePoll: poll });
  const tasks = [make('clean', 'CLEAN'), make('voted', 'VOTING', 'other', { eligibleMemberIds: ['me'], votes: [{ memberId: 'me' }] }), make('other-cleaning', 'PENDING_CLEAN'), make('vote', 'VOTING', 'other', { eligibleMemberIds: ['me'], votes: [] }), make('my-cleaning', 'PENDING_CLEAN', 'me')];
  const before = JSON.stringify(tasks);
  assert.deepEqual([...tasks].sort((a,b) => taskPriority(a, 'me') - taskPriority(b, 'me')).map(t => t.id), ['my-cleaning','vote','other-cleaning','voted','clean']);
  assert.equal(JSON.stringify(tasks), before);
  assert.equal(taskPriority(make('ineligible', 'VOTING', 'other', { eligibleMemberIds: ['other'], votes: [] }), 'me'), 3);
});
