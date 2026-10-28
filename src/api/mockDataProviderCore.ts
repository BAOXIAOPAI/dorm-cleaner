import type { IDataProvider } from './dataProvider';
import type { DormGroup, Member, Task, Poll, CleaningLog, VoteDecision, TaskRosterItem } from '../types';

export interface MockStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

interface LocalDorm {
  dorm: DormGroup;
  members: Member[];
  pins: Record<string, string>;
  tasks: Task[];
  polls: Poll[];
  pollVoters: Record<string, string[]>;
  pendingRosterMembers: Record<string, string[]>;
  logs: CleaningLog[];
}

interface LocalDatabase {
  version: 1;
  nextId: number;
  dorms: Record<string, LocalDorm>;
}

type Session = { dormId: string; memberId: string };
const POLL_LIFETIME = 24 * 60 * 60 * 1000;
const COLORS = ['#2563EB', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4'];
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function makeRoster(taskId: string, members: Member[]): TaskRosterItem[] {
  return members.map((member, index) => ({
    id: `roster-${taskId}-${member.id}`, taskId, memberId: member.id, memberName: member.name,
    orderIndex: index, avatarColor: member.avatarColor,
  }));
}

function createDatabase(now: number): LocalDatabase {
  const createdAt = new Date(now).toISOString();
  const members: Member[] = ['老王 (舍长)', '小李', '阿强', '大明'].map((name, index) => ({
    id: `m-${index + 1}`, dormId: 'dorm-602', name, role: index === 0 ? 'LEADER' : 'MEMBER',
    avatarColor: COLORS[index], createdAt,
  }));
  const titles = [
    ['task-toilet', '厕所与地面深度打扫', '包括马桶内胆、地漏毛发清理与拖地'],
    ['task-sink', '洗漱水池与镜面清洁', '清除洗漱台水垢、清理牙膏渍并擦亮浴室镜'],
  ];
  const tasks: Task[] = titles.map(([id, title, description], index) => ({
    id, dormId: 'dorm-602', title, description, status: 'CLEAN', currentRosterIndex: index === 0 ? 1 : 0,
    rosters: makeRoster(id, members),
  }));
  return {
    version: 1, nextId: 1,
    dorms: {
      'dorm-602': {
        dorm: { id: 'dorm-602', name: '602 神仙居', code: '60201', leaderId: 'm-1', createdAt },
        members, pins: Object.fromEntries(members.map((member) => [member.id, '1234'])),
        tasks, polls: [], pollVoters: {}, pendingRosterMembers: {}, logs: [],
      },
    },
  };
}

/** 单机演示数据引擎。写入成功后才更新内存并发布变化；所有操作串行执行。 */
export class MockDataProvider implements IDataProvider {
  private database: LocalDatabase | null = null;
  private session: Session | null = null;
  private queue: Promise<void> = Promise.resolve();
  private listeners = new Map<string, Set<() => void>>();
  private readonly storage: MockStorage;
  private readonly storageKey: string;
  private readonly now: () => number;

  constructor(options: { storage: MockStorage; storageKey?: string; now?: () => number }) {
    this.storage = options.storage;
    this.storageKey = options.storageKey || '@dorm_cleaner_mock_db';
    this.now = options.now || Date.now;
  }

  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async load(): Promise<void> {
    if (this.database) return;
    const saved = await this.storage.getItem(this.storageKey);
    if (saved === null) {
      const database = createDatabase(this.now());
      await this.storage.setItem(this.storageKey, JSON.stringify(database));
      this.database = database;
      return;
    }
    let database: LocalDatabase;
    try {
      database = JSON.parse(saved);
      if (database.version !== 1 || !Number.isSafeInteger(database.nextId) || !database.dorms) throw new Error('invalid version');
      for (const local of Object.values(database.dorms)) {
        if (!local.dorm?.id || !Array.isArray(local.members) || !local.pins ||
            !Array.isArray(local.tasks) || !Array.isArray(local.polls) || !Array.isArray(local.logs) ||
            !local.pollVoters || !local.pendingRosterMembers) throw new Error('invalid dorm');
      }
    } catch {
      throw new Error('本机宿舍数据损坏或版本不兼容，请保留数据并联系维护者');
    }
    this.database = database;
  }

  private notify(dormIds: string[]): void {
    for (const dormId of new Set(dormIds)) {
      for (const listener of this.listeners.get(dormId) || []) {
        try { listener(); } catch (error) { console.warn('本机数据监听失败:', error); }
      }
    }
  }

  private async commit(database: LocalDatabase, dormIds: string[]): Promise<void> {
    await this.storage.setItem(this.storageKey, JSON.stringify(database));
    this.database = database;
    this.notify(dormIds);
  }

  private appendWaitingMembers(local: LocalDorm, task: Task): void {
    const members = task.rosters.map((roster) => this.member(local, roster.memberId));
    for (const memberId of local.pendingRosterMembers[task.id] || []) {
      if (!members.some((member) => member.id === memberId)) members.push(this.member(local, memberId));
    }
    task.rosters = makeRoster(task.id, members);
    delete local.pendingRosterMembers[task.id];
  }

  private async expirePolls(): Promise<void> {
    const database = clone(this.database!);
    const changed: string[] = [];
    for (const local of Object.values(database.dorms)) {
      for (const poll of local.polls) {
        if (poll.status !== 'ACTIVE' || this.now() - Date.parse(poll.createdAt) < POLL_LIFETIME) continue;
        poll.status = 'REJECTED';
        poll.resolvedAt = this.timestamp();
        const task = local.tasks.find((item) => item.id === poll.taskId);
        if (task?.status === 'VOTING') {
          task.status = 'CLEAN';
          this.appendWaitingMembers(local, task);
        }
        changed.push(local.dorm.id);
      }
    }
    if (changed.length) await this.commit(database, changed);
  }

  private operation<T>(work: (database: LocalDatabase) => Promise<T>): Promise<T> {
    return this.serialize(async () => {
      await this.load();
      await this.expirePolls();
      return work(this.database!);
    });
  }

  private timestamp(): string { return new Date(this.now()).toISOString(); }
  private id(database: LocalDatabase, prefix: string): string { return `${prefix}-${this.now()}-${database.nextId++}`; }

  private local(database: LocalDatabase, dormId: string): LocalDorm {
    const local = Object.prototype.hasOwnProperty.call(database.dorms, dormId) ? database.dorms[dormId] : undefined;
    if (!local) throw new Error('本机没有这个宿舍，请核对邀请码');
    return local;
  }

  private member(local: LocalDorm, memberId: string): Member {
    const member = local.members.find((item) => item.id === memberId);
    if (!member) throw new Error('成员不属于这个宿舍');
    return member;
  }

  private actor(local: LocalDorm, memberId: string, leaderOnly = false): Member {
    if (this.session?.dormId !== local.dorm.id || this.session.memberId !== memberId) throw new Error('当前登录身份无权进行此操作');
    const member = this.member(local, memberId);
    if (leaderOnly && (member.role !== 'LEADER' || local.dorm.leaderId !== member.id)) throw new Error('只有舍长可以进行此操作');
    return member;
  }

  private findTask(database: LocalDatabase, taskId: string): { local: LocalDorm; task: Task } {
    const local = this.local(database, this.session?.dormId || '');
    const task = local.tasks.find((item) => item.id === taskId);
    if (!task) throw new Error('当前宿舍没有这个任务');
    return { local, task };
  }

  private findPoll(database: LocalDatabase, pollId: string): { local: LocalDorm; poll: Poll; task: Task } {
    const local = this.local(database, this.session?.dormId || '');
    const poll = local.polls.find((item) => item.id === pollId);
    if (!poll) throw new Error('当前宿舍没有这个投票');
    if (poll.status !== 'ACTIVE') throw new Error('投票已结束或已超时');
    const task = local.tasks.find((item) => item.id === poll.taskId);
    if (!task || task.status !== 'VOTING') throw new Error('任务当前不在投票状态');
    return { local, poll, task };
  }

  private rosterMembers(local: LocalDorm, memberIds: string[]): Member[] {
    if (!memberIds.length || new Set(memberIds).size !== memberIds.length) throw new Error('排班至少需要一位成员，且不能重复');
    return memberIds.map((id) => this.member(local, id));
  }

  private resolve(local: LocalDorm, poll: Poll, task: Task, approve: boolean): void {
    poll.status = approve ? 'APPROVED' : 'REJECTED';
    poll.resolvedAt = this.timestamp();
    task.status = approve ? 'PENDING_CLEAN' : 'CLEAN';
    if (!approve) this.appendWaitingMembers(local, task);
  }

  async joinOrCreateDorm(params: { dormName?: string; dormCode: string; memberName: string; pinCode: string; isCreating: boolean }): Promise<{ dorm: DormGroup; member: Member }> {
    return this.operation(async (current) => {
      const name = params.memberName.trim();
      const pin = params.pinCode.trim();
      if (!name || name.length > 50) throw new Error('昵称需要为 1–50 个字符');
      if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN 需要为 4–6 位数字');
      const database = clone(current);
      let code = params.dormCode.trim().toUpperCase();
      let local: LocalDorm;
      let member: Member;
      if (params.isCreating) {
        if (!code) {
          do { code = Math.random().toString(36).slice(2, 8).padEnd(6, '0').toUpperCase(); }
          while (Object.values(database.dorms).some((item) => item.dorm.code === code));
        }
        if (!/^[A-Z0-9]{4,8}$/.test(code)) throw new Error('邀请码需要为 4–8 位字母或数字');
        if (Object.values(database.dorms).some((item) => item.dorm.code === code)) throw new Error('邀请码已存在，请使用其他邀请码');
        const dormId = this.id(database, 'dorm');
        member = { id: this.id(database, 'member'), dormId, name, role: 'LEADER', avatarColor: COLORS[0], createdAt: this.timestamp() };
        local = {
          dorm: { id: dormId, name: params.dormName?.trim() || '我的温馨宿舍', code, leaderId: member.id, createdAt: this.timestamp() },
          members: [member], pins: { [member.id]: pin }, tasks: [], polls: [], pollVoters: {}, pendingRosterMembers: {}, logs: [],
        };
        const taskId = this.id(database, 'task');
        local.tasks.push({ id: taskId, dormId, title: '卫生间深度保洁', description: '洗手台、马桶和瓷砖缝刷洗', status: 'CLEAN', currentRosterIndex: 0, rosters: makeRoster(taskId, [member]) });
        database.dorms[dormId] = local;
      } else {
        local = Object.values(database.dorms).find((item) => item.dorm.code === code)!;
        if (!local) throw new Error('本机未找到该邀请码对应的宿舍；离线模式不能跨手机加入');
        const existing = local.members.find((item) => item.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          if (local.pins[existing.id] !== pin) throw new Error('PIN 密码不匹配');
          this.session = { dormId: local.dorm.id, memberId: existing.id };
          return clone({ dorm: local.dorm, member: existing });
        }
        member = { id: this.id(database, 'member'), dormId: local.dorm.id, name, role: 'MEMBER', avatarColor: COLORS[local.members.length % COLORS.length], createdAt: this.timestamp() };
        local.members.push(member);
        local.pins[member.id] = pin;
        for (const task of local.tasks) {
          if (task.status === 'CLEAN') task.rosters = makeRoster(task.id, [...task.rosters.map((roster) => this.member(local, roster.memberId)), member]);
          else (local.pendingRosterMembers[task.id] ||= []).push(member.id);
        }
      }
      await this.commit(database, [local.dorm.id]);
      this.session = { dormId: local.dorm.id, memberId: member.id };
      return clone({ dorm: local.dorm, member });
    });
  }

  async restoreSession(session: Session): Promise<{ dorm: DormGroup; member: Member } | null> {
    return this.operation(async (database) => {
      const local = Object.prototype.hasOwnProperty.call(database.dorms, session.dormId) ? database.dorms[session.dormId] : undefined;
      const member = local?.members.find((item) => item.id === session.memberId);
      this.session = member ? { ...session } : null;
      return member && local ? clone({ dorm: local.dorm, member }) : null;
    });
  }

  async switchDemoMember(dormId: string, memberId: string): Promise<{ dorm: DormGroup; member: Member }> {
    return this.operation(async (database) => {
      if (dormId !== 'dorm-602') throw new Error('只有预置演示宿舍支持直接切换身份');
      const local = this.local(database, dormId);
      const member = this.member(local, memberId);
      this.session = { dormId, memberId };
      return clone({ dorm: local.dorm, member });
    });
  }

  async logout(): Promise<void> { await this.serialize(async () => { this.session = null; }); }

  async getDormDetails(dormId: string): Promise<{ dorm: DormGroup; members: Member[]; tasks: Task[]; logs: CleaningLog[] }> {
    return this.operation(async (database) => {
      const local = this.local(database, dormId);
      this.actor(local, this.session?.memberId || '');
      return clone({
        dorm: local.dorm, members: local.members,
        tasks: local.tasks.map((task) => {
          const poll = local.polls.find((item) => item.taskId === task.id && item.status === 'ACTIVE');
          return {
            ...task,
            activePoll: poll ? {
              ...poll,
              eligibleMemberIds: [...local.pollVoters[poll.id]],
              expiresAt: new Date(Date.parse(poll.createdAt) + POLL_LIFETIME).toISOString(),
            } : undefined,
          };
        }),
        logs: [...local.logs].sort((a, b) => Date.parse(b.cleanedAt) - Date.parse(a.cleanedAt)),
      });
    });
  }

  async createTask(params: { dormId: string; title: string; description: string; rosterMemberIds: string[]; actorId: string }): Promise<Task> {
    return this.operation(async (current) => {
      const database = clone(current);
      const local = this.local(database, params.dormId);
      this.actor(local, params.actorId, true);
      const title = params.title.trim();
      if (!title || title.length > 100) throw new Error('任务名称需要为 1–100 个字符');
      const members = this.rosterMembers(local, params.rosterMemberIds);
      const taskId = this.id(database, 'task');
      const task: Task = { id: taskId, dormId: params.dormId, title, description: params.description.trim(), status: 'CLEAN', currentRosterIndex: 0, rosters: makeRoster(taskId, members) };
      local.tasks.push(task);
      await this.commit(database, [local.dorm.id]);
      return clone(task);
    });
  }

  async updateTaskRoster(taskId: string, memberIdsInOrder: string[], actorId: string): Promise<void> {
    return this.operation(async (current) => {
      const database = clone(current);
      const { local, task } = this.findTask(database, taskId);
      this.actor(local, actorId, true);
      if (task.status !== 'CLEAN') throw new Error('投票或待打扫期间不能修改排班');
      const members = this.rosterMembers(local, memberIdsInOrder);
      if (members.length !== task.rosters.length || task.rosters.some((roster) => !memberIdsInOrder.includes(roster.memberId))) throw new Error('重排需要保留原队列中的所有成员');
      const nextIndex = memberIdsInOrder.indexOf(task.rosters[task.currentRosterIndex]?.memberId);
      if (nextIndex < 0) throw new Error('重排不能移除当前责任人');
      task.rosters = makeRoster(task.id, members);
      task.currentRosterIndex = nextIndex;
      await this.commit(database, [local.dorm.id]);
    });
  }

  async createPoll(params: { dormId: string; taskId: string; initiatorId: string; reason?: string }): Promise<Poll> {
    return this.operation(async (current) => {
      const database = clone(current);
      const { local, task } = this.findTask(database, params.taskId);
      if (local.dorm.id !== params.dormId) throw new Error('任务不属于当前宿舍');
      const initiator = this.actor(local, params.initiatorId);
      if (task.status !== 'CLEAN' || local.polls.some((poll) => poll.taskId === task.id && poll.status === 'ACTIVE')) throw new Error('该任务正在投票或等待打扫，请勿重复发起');
      const target = task.rosters[task.currentRosterIndex];
      if (!target) throw new Error('排班列表中无有效责任人');
      const pollId = this.id(database, 'poll');
      const poll: Poll = {
        id: pollId, dormId: local.dorm.id, taskId: task.id, taskTitle: task.title,
        initiatorId: initiator.id, initiatorName: initiator.name, targetMemberId: target.memberId, targetMemberName: target.memberName,
        reason: params.reason?.trim() || '感觉有点脏了，大家投票看看要不要打扫', status: 'ACTIVE', createdAt: this.timestamp(),
        votes: [{ id: this.id(database, 'vote'), pollId, memberId: initiator.id, memberName: initiator.name, decision: 'AGREE', createdAt: this.timestamp() }],
        agreeCount: 1, disagreeCount: 0, threshold: Math.ceil(local.members.length / 2),
        expiresAt: new Date(this.now() + POLL_LIFETIME).toISOString(),
        eligibleMemberIds: local.members.map((member) => member.id),
      };
      local.polls.push(poll);
      local.pollVoters[poll.id] = local.members.map((member) => member.id);
      task.status = 'VOTING';
      if (poll.agreeCount >= poll.threshold || initiator.role === 'LEADER') this.resolve(local, poll, task, true);
      await this.commit(database, [local.dorm.id]);
      return clone(poll);
    });
  }

  async castVote(params: { pollId: string; memberId: string; decision: VoteDecision }): Promise<{ poll: Poll; task: Task }> {
    return this.operation(async (current) => {
      const database = clone(current);
      const { local, poll, task } = this.findPoll(database, params.pollId);
      const member = this.actor(local, params.memberId);
      if (!local.pollVoters[poll.id]?.includes(member.id)) throw new Error('入舍前发起的投票无法参与，请等待下一轮');
      if (params.decision !== 'AGREE' && params.decision !== 'DISAGREE') throw new Error('无效的投票选项');
      const existing = poll.votes.find((vote) => vote.memberId === member.id);
      if (existing) { existing.decision = params.decision; existing.createdAt = this.timestamp(); }
      else poll.votes.push({ id: this.id(database, 'vote'), pollId: poll.id, memberId: member.id, memberName: member.name, decision: params.decision, createdAt: this.timestamp() });
      poll.agreeCount = poll.votes.filter((vote) => vote.decision === 'AGREE').length;
      poll.disagreeCount = poll.votes.filter((vote) => vote.decision === 'DISAGREE').length;
      if (poll.agreeCount >= poll.threshold || (member.role === 'LEADER' && params.decision === 'AGREE')) this.resolve(local, poll, task, true);
      else if (poll.disagreeCount > local.pollVoters[poll.id].length - poll.threshold) this.resolve(local, poll, task, false);
      await this.commit(database, [local.dorm.id]);
      return clone({ poll, task });
    });
  }

  async leaderForceResolvePoll(params: { pollId: string; leaderId: string; approve: boolean }): Promise<{ poll: Poll; task: Task }> {
    return this.operation(async (current) => {
      const database = clone(current);
      const { local, poll, task } = this.findPoll(database, params.pollId);
      this.actor(local, params.leaderId, true);
      this.resolve(local, poll, task, params.approve);
      await this.commit(database, [local.dorm.id]);
      return clone({ poll, task });
    });
  }

  async completeCleaning(params: { taskId: string; memberId: string; note?: string }): Promise<Task> {
    return this.operation(async (current) => {
      const database = clone(current);
      const { local, task } = this.findTask(database, params.taskId);
      const actor = this.actor(local, params.memberId);
      if (task.status !== 'PENDING_CLEAN') throw new Error('任务当前无需打扫或已经完成，请勿重复打卡');
      const targetId = task.rosters[task.currentRosterIndex]?.memberId;
      if (!targetId) throw new Error('排班列表中无有效责任人');
      const target = this.member(local, targetId);
      if (target.id !== actor.id && (actor.role !== 'LEADER' || local.dorm.leaderId !== actor.id)) {
        throw new Error('只有当前责任人或舍长可以确认完成打扫');
      }
      const note = params.note?.trim() || '已打扫完毕';
      local.logs.push({
        id: this.id(database, 'log'), taskId: task.id, taskTitle: task.title,
        memberId: target.id, memberName: target.name, cleanedAt: this.timestamp(),
        note: actor.id === target.id ? note : `${note}（舍长 ${actor.name} 代确认）`,
      });
      this.appendWaitingMembers(local, task);
      task.currentRosterIndex = (task.currentRosterIndex + 1) % task.rosters.length;
      task.status = 'CLEAN';
      task.lastCleanedAt = this.timestamp();
      task.lastCleanedByName = target.name;
      await this.commit(database, [local.dorm.id]);
      return clone(task);
    });
  }

  subscribeToChanges(dormId: string, onChange: () => void): () => void {
    if (!this.listeners.has(dormId)) this.listeners.set(dormId, new Set());
    this.listeners.get(dormId)!.add(onChange);
    return () => { this.listeners.get(dormId)?.delete(onChange); };
  }
}
