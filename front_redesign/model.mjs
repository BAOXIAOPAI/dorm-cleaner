// This is an isolated design-demo model. It does not read the application's
// AsyncStorage session, connect to Supabase, or contain real member credentials.
const DAY = 24 * 60 * 60 * 1000;
const toIso = (date) => new Date(date).toISOString();
const requiredText = (value, label, max) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`请输入${label}`);
  if (value.trim().length > max) throw new Error(`${label}请控制在 ${max} 字以内`);
  return value.trim();
};
const optionalText = (value, max = 500) => {
  if (typeof value !== 'string') throw new Error('文字内容格式不正确');
  if (value.trim().length > max) throw new Error(`内容请控制在 ${max} 字以内`);
  return value.trim();
};

export function createDemo(now = new Date()) {
  const instant = new Date(now).getTime();
  const members = [
    { id: 'm-1', name: '老王', role: 'LEADER', tone: 'green' },
    { id: 'm-2', name: '小李', role: 'MEMBER', tone: 'blue' },
    { id: 'm-3', name: '阿强', role: 'MEMBER', tone: 'amber' },
    { id: 'm-4', name: '大明', role: 'MEMBER', tone: 'rose' },
  ];
  const roster = members.map(({ id }) => id);
  const logSpecs = [
    ['task-floor', '公共地面', 'm-4', 1, 19],
    ['task-bathroom', '卫生间', 'm-2', 2, 20],
    ['task-balcony', '阳台', 'm-1', 3, 17],
    ['task-floor', '公共地面', 'm-3', 4, 18],
    ['task-bathroom', '卫生间', 'm-1', 5, 20],
    ['task-balcony', '阳台', 'm-4', 6, 16],
  ];
  const logs = logSpecs.map(([taskId, taskTitle, memberId, daysAgo, hour], index) => {
    const date = new Date(instant - daysAgo * DAY);
    date.setHours(hour, 10 + index * 3, 0, 0);
    return {
      id: `demo-log-${index + 1}`, taskId, taskTitle, memberId,
      memberName: members.find(({ id }) => id === memberId).name,
      cleanedAt: toIso(date), note: '已打扫干净',
    };
  });
  const task = (id, title, description, status, index, poll = null) => {
    const latest = logs.find((log) => log.taskId === id);
    return {
      id, title, description, status, roster: [...roster], index,
      lastCleanedAt: latest?.cleanedAt ?? null,
      lastCleanedByName: latest?.memberName ?? null, poll,
    };
  };
  return {
    version: 1,
    dorm: { id: 'dorm-602', name: '602 寝室', code: '60201' },
    members, currentMemberId: 'm-2',
    tasks: [
      task('task-balcony', '阳台', '清扫地面，擦净洗手台，清理地漏。', 'PENDING_CLEAN', 1),
      task('task-bathroom', '卫生间', '刷洗便池，清洁洗漱台和地面。', 'VOTING', 2, {
        initiatorId: 'm-4', reason: '地面有些积水，洗漱台也该清理了。',
        createdAt: toIso(instant - 35 * 60 * 1000),
        expiresAt: toIso(instant - 35 * 60 * 1000 + DAY),
        eligibleIds: [...roster], threshold: Math.ceil(members.length / 2),
        votes: [{ memberId: 'm-4', decision: 'AGREE' }],
      }),
      task('task-floor', '公共地面', '扫净过道，拖洗地面，倒掉公共垃圾。', 'CLEAN', 0),
    ],
    logs,
  };
}

export function actor(state) {
  const member = state.members.find(({ id }) => id === state.currentMemberId);
  if (!member) throw new Error('当前身份已失效，请重新选择演示室友');
  return member;
}

const findTask = (state, taskId) => {
  const task = state.tasks.find(({ id }) => id === taskId);
  if (!task) throw new Error('找不到这个清洁项目');
  return task;
};

export function assignee(state, task) {
  return state.members.find(({ id }) => id === task.roster[task.index]) ?? null;
}

export function nextAssignee(state, task) {
  if (!task.roster.length) return null;
  return state.members.find(({ id }) => id === task.roster[(task.index + 1) % task.roster.length]) ?? null;
}

export function switchActor(state, id) {
  if (state.dorm.id !== 'dorm-602') throw new Error('只有演示宿舍可以切换室友');
  if (!state.members.some((member) => member.id === id)) throw new Error('找不到这位室友');
  state.currentMemberId = id;
  return actor(state);
}

function settle(task, approved) {
  task.status = approved ? 'PENDING_CLEAN' : 'CLEAN';
  task.poll = null;
}

export function expirePolls(state, now = new Date()) {
  const expired = [];
  const instant = new Date(now).getTime();
  for (const task of state.tasks) {
    if (task.status === 'VOTING' && task.poll && new Date(task.poll.expiresAt).getTime() <= instant) {
      expired.push(task.id);
      settle(task, false);
    }
  }
  return expired;
}

function activePoll(state, taskId) {
  expirePolls(state);
  const task = findTask(state, taskId);
  if (task.status !== 'VOTING' || !task.poll) throw new Error('本次投票已结束');
  return task;
}

export function startPoll(state, taskId, reason = '') {
  expirePolls(state);
  const member = actor(state);
  const task = findTask(state, taskId);
  if (task.status !== 'CLEAN') throw new Error('这个项目正在投票或等待打扫');
  if (!assignee(state, task)) throw new Error('请先为项目安排当班室友');
  const message = optionalText(reason) || '这里需要打扫了，一起确认一下吧。';
  const instant = Date.now();
  task.poll = {
    initiatorId: member.id, reason: message,
    createdAt: toIso(instant), expiresAt: toIso(instant + DAY),
    eligibleIds: state.members.map(({ id }) => id),
    threshold: Math.ceil(state.members.length / 2),
    votes: [{ memberId: member.id, decision: 'AGREE' }],
  };
  task.status = 'VOTING';
  if (member.role === 'LEADER' || task.poll.threshold <= 1) settle(task, true);
  return task;
}

export function vote(state, taskId, decision) {
  const member = actor(state);
  const task = activePoll(state, taskId);
  const poll = task.poll;
  if (decision !== 'AGREE' && decision !== 'DISAGREE') throw new Error('请选择需要打扫或暂时不用');
  if (!poll.eligibleIds.includes(member.id)) throw new Error('你在本轮发起后加入，可从下一轮参与');
  const existing = poll.votes.find(({ memberId }) => memberId === member.id);
  if (existing) existing.decision = decision;
  else poll.votes.push({ memberId: member.id, decision });
  const agreed = poll.votes.filter((item) => item.decision === 'AGREE').length;
  const disagreed = poll.votes.filter((item) => item.decision === 'DISAGREE').length;
  if (agreed >= poll.threshold || (member.role === 'LEADER' && decision === 'AGREE')) settle(task, true);
  else if (disagreed > poll.eligibleIds.length - poll.threshold) settle(task, false);
  return task;
}

export function resolvePoll(state, taskId, approved) {
  if (actor(state).role !== 'LEADER') throw new Error('只有舍长可以直接处理投票');
  if (typeof approved !== 'boolean') throw new Error('请选择通过或关闭投票');
  const task = activePoll(state, taskId);
  settle(task, approved);
  return task;
}

export function complete(state, taskId, note = '') {
  const member = actor(state);
  const task = findTask(state, taskId);
  if (task.status !== 'PENDING_CLEAN') throw new Error('项目当前无需打扫或已经完成');
  const target = assignee(state, task);
  if (!target) throw new Error('找不到当班室友');
  if (member.id !== target.id && member.role !== 'LEADER') throw new Error('只有当班室友或舍长可以确认完成');
  const text = optionalText(note) || '已打扫干净';
  const cleanedAt = toIso(new Date());
  const log = {
    id: `log-${Date.now()}-${state.logs.length + 1}`, taskId: task.id, taskTitle: task.title,
    memberId: target.id, memberName: target.name, cleanedAt,
    note: member.id === target.id ? text : `${text}（舍长 ${member.name} 代确认）`,
  };
  state.logs.unshift(log);
  task.status = 'CLEAN';
  task.poll = null;
  task.index = (task.index + 1) % task.roster.length;
  task.lastCleanedAt = cleanedAt;
  task.lastCleanedByName = target.name;
  return task;
}

export function addTask(state, title, description = '') {
  if (actor(state).role !== 'LEADER') throw new Error('只有舍长可以新增清洁项目');
  const name = requiredText(title, '项目名称', 100);
  const text = optionalText(description);
  const task = {
    id: `task-${Date.now()}-${state.tasks.length + 1}`, title: name, description: text,
    status: 'CLEAN', roster: state.members.map(({ id }) => id), index: 0,
    lastCleanedAt: null, lastCleanedByName: null, poll: null,
  };
  state.tasks.push(task);
  return task;
}

export function reorder(state, taskId, memberIds) {
  if (actor(state).role !== 'LEADER') throw new Error('只有舍长可以调整排班');
  expirePolls(state);
  const task = findTask(state, taskId);
  if (task.status !== 'CLEAN') throw new Error('本轮进行中，结束后才能调整排班');
  if (!Array.isArray(memberIds) || memberIds.length !== task.roster.length ||
      new Set(memberIds).size !== memberIds.length ||
      memberIds.some((id) => !task.roster.includes(id))) throw new Error('调整顺序时请保留原有的全部室友');
  const currentId = task.roster[task.index];
  task.roster = [...memberIds];
  task.index = task.roster.indexOf(currentId);
  return task;
}

// Validate every nested shape before the UI renders a cached demo. The caller
// decides how to show recovery; validation never changes or clears saved data.
export function validateSnapshot(state) {
  const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const text = (value) => typeof value === 'string' && value.trim().length > 0;
  const iso = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
  const unique = (values) => new Set(values).size === values.length;
  try {
    if (!object(state) || state.version !== 1 || !object(state.dorm) ||
        !['id', 'name', 'code'].every((key) => text(state.dorm[key])) ||
        !Array.isArray(state.members) || !state.members.length ||
        !Array.isArray(state.tasks) || !Array.isArray(state.logs)) return false;

    if (!state.members.every((member) => object(member) && text(member.id) && text(member.name) &&
        ['LEADER', 'MEMBER'].includes(member.role) && ['green', 'blue', 'amber', 'rose'].includes(member.tone))) return false;
    const memberIds = state.members.map(({ id }) => id);
    if (!unique(memberIds) || !memberIds.includes(state.currentMemberId)) return false;

    if (!state.tasks.every((task) => {
      if (!object(task) || !text(task.id) || !text(task.title) || typeof task.description !== 'string' ||
          !['CLEAN', 'VOTING', 'PENDING_CLEAN'].includes(task.status) ||
          !Array.isArray(task.roster) || !task.roster.length || !unique(task.roster) ||
          !task.roster.every((id) => memberIds.includes(id)) ||
          !Number.isInteger(task.index) || task.index < 0 || task.index >= task.roster.length ||
          !(task.lastCleanedAt === null || iso(task.lastCleanedAt)) ||
          !(task.lastCleanedByName === null || typeof task.lastCleanedByName === 'string')) return false;
      if (task.status !== 'VOTING') return task.poll === null;
      const poll = task.poll;
      if (!object(poll) || !memberIds.includes(poll.initiatorId) || typeof poll.reason !== 'string' ||
          !iso(poll.createdAt) || !iso(poll.expiresAt) || poll.expiresAt <= poll.createdAt ||
          !Array.isArray(poll.eligibleIds) || !poll.eligibleIds.length || !unique(poll.eligibleIds) ||
          !poll.eligibleIds.every((id) => memberIds.includes(id)) || !poll.eligibleIds.includes(poll.initiatorId) ||
          !Number.isInteger(poll.threshold) || poll.threshold !== Math.ceil(poll.eligibleIds.length / 2) ||
          !Array.isArray(poll.votes)) return false;
      if (!poll.votes.every((item) => object(item) && poll.eligibleIds.includes(item.memberId) &&
          ['AGREE', 'DISAGREE'].includes(item.decision)) || !unique(poll.votes.map(({ memberId }) => memberId))) return false;
      const agrees = poll.votes.filter(({ decision }) => decision === 'AGREE');
      const disagrees = poll.votes.length - agrees.length;
      // A resolved result cannot be restored as an active voting screen.
      return agrees.length < poll.threshold && disagrees <= poll.eligibleIds.length - poll.threshold &&
        !agrees.some(({ memberId }) => state.members.find(({ id }) => id === memberId).role === 'LEADER');
    })) return false;
    const taskIds = state.tasks.map(({ id }) => id);
    if (!unique(taskIds)) return false;

    if (!state.logs.every((log) => object(log) && text(log.id) && taskIds.includes(log.taskId) &&
        text(log.taskTitle) && memberIds.includes(log.memberId) && text(log.memberName) &&
        iso(log.cleanedAt) && typeof log.note === 'string')) return false;
    return unique(state.logs.map(({ id }) => id));
  } catch {
    return false;
  }
}
