// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 离线/演示 Mock 数据提供者
// ==============================================================================

import { IDataProvider } from './dataProvider';
import { DormGroup, Member, Task, Poll, CleaningLog, VoteDecision, TaskRosterItem } from '../types';

const INITIAL_MEMBERS: Member[] = [
  {
    id: 'm-1',
    dormId: 'dorm-602',
    name: '老王 (舍长)',
    pinCode: '1234',
    role: 'LEADER',
    avatarColor: '#2563EB',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'm-2',
    dormId: 'dorm-602',
    name: '小李',
    pinCode: '1234',
    role: 'MEMBER',
    avatarColor: '#10B981',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'm-3',
    dormId: 'dorm-602',
    name: '阿强',
    pinCode: '1234',
    role: 'MEMBER',
    avatarColor: '#F59E0B',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'm-4',
    dormId: 'dorm-602',
    name: '大明',
    pinCode: '1234',
    role: 'MEMBER',
    avatarColor: '#8B5CF6',
    createdAt: new Date().toISOString(),
  },
];

const INITIAL_DORM: DormGroup = {
  id: 'dorm-602',
  name: '602 神仙居',
  code: '60201',
  leaderId: 'm-1',
  createdAt: new Date().toISOString(),
};

const buildRosters = (taskId: string, memberIds: string[]): TaskRosterItem[] => {
  return memberIds.map((id, index) => {
    const mem = INITIAL_MEMBERS.find((m) => m.id === id);
    return {
      id: `roster-${taskId}-${id}`,
      taskId,
      memberId: id,
      memberName: mem ? mem.name : '未知室友',
      orderIndex: index,
      avatarColor: mem ? mem.avatarColor : '#64748B',
    };
  });
};

const INITIAL_TASKS: Task[] = [
  {
    id: 'task-toilet',
    dormId: 'dorm-602',
    title: '厕所与地面深度打扫',
    description: '包括马桶内胆、地漏毛发清理与拖地',
    status: 'CLEAN',
    currentRosterIndex: 1, // 当前当班人: 小李
    rosters: buildRosters('task-toilet', ['m-1', 'm-2', 'm-3', 'm-4']),
    lastCleanedAt: new Date(Date.now() - 3600 * 1000 * 48).toISOString(),
    lastCleanedByName: '老王 (舍长)',
  },
  {
    id: 'task-sink',
    dormId: 'dorm-602',
    title: '洗漱水池与镜面清洁',
    description: '清除洗漱台水垢、清理牙膏渍并擦亮浴室镜',
    status: 'CLEAN',
    currentRosterIndex: 0, // 当前当班人: 老王
    rosters: buildRosters('task-sink', ['m-1', 'm-2', 'm-3', 'm-4']),
    lastCleanedAt: new Date(Date.now() - 3600 * 1000 * 24).toISOString(),
    lastCleanedByName: '大明',
  },
];

class MockDataProvider implements IDataProvider {
  private dorm: DormGroup = { ...INITIAL_DORM };
  private members: Member[] = [...INITIAL_MEMBERS];
  private tasks: Task[] = [...INITIAL_TASKS];
  private polls: Poll[] = [];
  private logs: CleaningLog[] = [
    {
      id: 'log-1',
      taskId: 'task-toilet',
      taskTitle: '厕所与地面深度打扫',
      memberId: 'm-1',
      memberName: '老王 (舍长)',
      cleanedAt: new Date(Date.now() - 3600 * 1000 * 48).toISOString(),
      note: '刷得很干净，喷了空气清新剂',
    },
  ];

  private listeners: (() => void)[] = [];

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  async joinOrCreateDorm(params: {
    dormName?: string;
    dormCode: string;
    memberName: string;
    pinCode: string;
    isCreating: boolean;
  }): Promise<{ dorm: DormGroup; member: Member }> {
    if (params.isCreating) {
      const dormId = `dorm-${Date.now()}`;
      const leaderId = `m-${Date.now()}`;
      const newDorm: DormGroup = {
        id: dormId,
        name: params.dormName || '我的温馨宿舍',
        code: params.dormCode || Math.random().toString(36).substring(2, 7).toUpperCase(),
        leaderId: leaderId,
        createdAt: new Date().toISOString(),
      };
      const newLeader: Member = {
        id: leaderId,
        dormId: dormId,
        name: params.memberName,
        pinCode: params.pinCode || '1234',
        role: 'LEADER',
        avatarColor: '#2563EB',
        createdAt: new Date().toISOString(),
      };

      this.dorm = newDorm;
      this.members = [newLeader];
      this.tasks = [
        {
          id: `task-${Date.now()}-1`,
          dormId,
          title: '卫生间深度保洁',
          description: '洗手台、马桶和瓷砖缝刷洗',
          status: 'CLEAN',
          currentRosterIndex: 0,
          rosters: [
            {
              id: `roster-1`,
              taskId: `task-${Date.now()}-1`,
              memberId: leaderId,
              memberName: newLeader.name,
              orderIndex: 0,
              avatarColor: newLeader.avatarColor,
            },
          ],
        },
      ];
      this.polls = [];
      this.logs = [];
      this.notify();
      return { dorm: newDorm, member: newLeader };
    } else {
      // 加入宿舍
      const existingMember = this.members.find(
        (m) => m.name.toLowerCase() === params.memberName.toLowerCase()
      );
      if (existingMember) {
        return { dorm: this.dorm, member: existingMember };
      }

      const colors = ['#EC4899', '#8B5CF6', '#10B981', '#F59E0B', '#06B6D4'];
      const newMember: Member = {
        id: `m-${Date.now()}`,
        dormId: this.dorm.id,
        name: params.memberName,
        pinCode: params.pinCode || '1234',
        role: 'MEMBER',
        avatarColor: colors[this.members.length % colors.length],
        createdAt: new Date().toISOString(),
      };

      this.members.push(newMember);

      // 自动将其排在已有任务的队尾
      this.tasks.forEach((task) => {
        task.rosters.push({
          id: `roster-${task.id}-${newMember.id}`,
          taskId: task.id,
          memberId: newMember.id,
          memberName: newMember.name,
          orderIndex: task.rosters.length,
          avatarColor: newMember.avatarColor,
        });
      });

      this.notify();
      return { dorm: this.dorm, member: newMember };
    }
  }

  async getDormDetails(dormId: string): Promise<{
    dorm: DormGroup;
    members: Member[];
    tasks: Task[];
    logs: CleaningLog[];
  }> {
    // 组装 activePoll
    const populatedTasks = this.tasks.map((task) => {
      const activePoll = this.polls.find(
        (p) => p.taskId === task.id && p.status === 'ACTIVE'
      );
      return {
        ...task,
        activePoll,
      };
    });

    return {
      dorm: this.dorm,
      members: [...this.members],
      tasks: populatedTasks,
      logs: [...this.logs].sort(
        (a, b) => new Date(b.cleanedAt).getTime() - new Date(a.cleanedAt).getTime()
      ),
    };
  }

  async createTask(params: {
    dormId: string;
    title: string;
    description: string;
    rosterMemberIds: string[];
  }): Promise<Task> {
    const taskId = `task-${Date.now()}`;
    const rosters: TaskRosterItem[] = params.rosterMemberIds.map((memId, idx) => {
      const m = this.members.find((item) => item.id === memId);
      return {
        id: `roster-${taskId}-${memId}`,
        taskId,
        memberId: memId,
        memberName: m ? m.name : '室友',
        orderIndex: idx,
        avatarColor: m ? m.avatarColor : '#64748B',
      };
    });

    const newTask: Task = {
      id: taskId,
      dormId: params.dormId,
      title: params.title,
      description: params.description,
      status: 'CLEAN',
      currentRosterIndex: 0,
      rosters,
    };

    this.tasks.push(newTask);
    this.notify();
    return newTask;
  }

  async updateTaskRoster(taskId: string, memberIdsInOrder: string[]): Promise<void> {
    const task = this.tasks.find((t) => t.id === taskId);
    if (!task) return;

    task.rosters = memberIdsInOrder.map((memId, idx) => {
      const m = this.members.find((item) => item.id === memId);
      return {
        id: `roster-${taskId}-${memId}`,
        taskId,
        memberId: memId,
        memberName: m ? m.name : '室友',
        orderIndex: idx,
        avatarColor: m ? m.avatarColor : '#64748B',
      };
    });

    if (task.currentRosterIndex >= task.rosters.length) {
      task.currentRosterIndex = 0;
    }
    this.notify();
  }

  async createPoll(params: {
    dormId: string;
    taskId: string;
    initiatorId: string;
    reason?: string;
  }): Promise<Poll> {
    const task = this.tasks.find((t) => t.id === params.taskId);
    if (!task) throw new Error('任务不存在');

    // 确定当班人员
    const targetRoster = task.rosters[task.currentRosterIndex] || task.rosters[0];
    if (!targetRoster) throw new Error('排班列表中无有效成员');

    const initiator = this.members.find((m) => m.id === params.initiatorId);
    const pollId = `poll-${Date.now()}`;

    // 发起人默认投下第一张赞成票
    const initialVote = {
      id: `vote-${Date.now()}`,
      pollId,
      memberId: params.initiatorId,
      memberName: initiator ? initiator.name : '室友',
      decision: 'AGREE' as VoteDecision,
      createdAt: new Date().toISOString(),
    };

    const threshold = Math.ceil(this.members.length / 2);

    const newPoll: Poll = {
      id: pollId,
      dormId: params.dormId,
      taskId: params.taskId,
      taskTitle: task.title,
      initiatorId: params.initiatorId,
      initiatorName: initiator ? initiator.name : '室友',
      targetMemberId: targetRoster.memberId,
      targetMemberName: targetRoster.memberName,
      reason: params.reason || '感觉有点脏了，大家投票看看要不要打扫',
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      votes: [initialVote],
      agreeCount: 1,
      disagreeCount: 0,
      threshold,
    };

    task.status = 'VOTING';
    this.polls.push(newPoll);

    // 检查是否发起人是舍长或1人宿舍直接达标
    const isLeader = initiator?.role === 'LEADER';
    if (newPoll.agreeCount >= threshold || isLeader) {
      newPoll.status = 'APPROVED';
      newPoll.resolvedAt = new Date().toISOString();
      task.status = 'PENDING_CLEAN';
    }

    this.notify();
    return newPoll;
  }

  async castVote(params: {
    pollId: string;
    memberId: string;
    decision: VoteDecision;
  }): Promise<{ poll: Poll; task: Task }> {
    const poll = this.polls.find((p) => p.id === params.pollId);
    if (!poll) throw new Error('投票不存在');
    if (poll.status !== 'ACTIVE') throw new Error('投票已结束');

    const member = this.members.find((m) => m.id === params.memberId);
    if (!member) throw new Error('成员不存在');

    const existingVoteIndex = poll.votes.findIndex((v) => v.memberId === params.memberId);
    const voteRecord = {
      id: `vote-${Date.now()}`,
      pollId: poll.id,
      memberId: member.id,
      memberName: member.name,
      decision: params.decision,
      createdAt: new Date().toISOString(),
    };

    if (existingVoteIndex >= 0) {
      poll.votes[existingVoteIndex] = voteRecord;
    } else {
      poll.votes.push(voteRecord);
    }

    // 重新计票
    poll.agreeCount = poll.votes.filter((v) => v.decision === 'AGREE').length;
    poll.disagreeCount = poll.votes.filter((v) => v.decision === 'DISAGREE').length;

    const task = this.tasks.find((t) => t.id === poll.taskId)!;

    // 判定逻辑：
    // 1. 赞成票 >= threshold
    // 2. 舍长投赞成票一票裁决
    const isLeaderAgree = member.role === 'LEADER' && params.decision === 'AGREE';
    if (poll.agreeCount >= poll.threshold || isLeaderAgree) {
      poll.status = 'APPROVED';
      poll.resolvedAt = new Date().toISOString();
      task.status = 'PENDING_CLEAN';
    } else if (poll.disagreeCount > this.members.length - poll.threshold) {
      // 反对票已达多数，驳回投票
      poll.status = 'REJECTED';
      poll.resolvedAt = new Date().toISOString();
      task.status = 'CLEAN';
    }

    this.notify();
    return { poll, task };
  }

  async leaderForceResolvePoll(params: {
    pollId: string;
    leaderId: string;
    approve: boolean;
  }): Promise<{ poll: Poll; task: Task }> {
    const poll = this.polls.find((p) => p.id === params.pollId);
    if (!poll) throw new Error('投票不存在');
    const task = this.tasks.find((t) => t.id === poll.taskId)!;

    if (params.approve) {
      poll.status = 'APPROVED';
      poll.resolvedAt = new Date().toISOString();
      task.status = 'PENDING_CLEAN';
    } else {
      poll.status = 'REJECTED';
      poll.resolvedAt = new Date().toISOString();
      task.status = 'CLEAN';
    }

    this.notify();
    return { poll, task };
  }

  async completeCleaning(params: {
    taskId: string;
    memberId: string;
    note?: string;
  }): Promise<Task> {
    const task = this.tasks.find((t) => t.id === params.taskId);
    if (!task) throw new Error('任务不存在');
    const member = this.members.find((m) => m.id === params.memberId);

    // 1. 记录履约日志
    const log: CleaningLog = {
      id: `log-${Date.now()}`,
      taskId: task.id,
      taskTitle: task.title,
      memberId: params.memberId,
      memberName: member ? member.name : '室友',
      cleanedAt: new Date().toISOString(),
      note: params.note || '已打扫完毕',
    };
    this.logs.unshift(log);

    // 2. 推进轮换队列指针: (index + 1) % length
    const totalRosters = Math.max(1, task.rosters.length);
    const nextIndex = (task.currentRosterIndex + 1) % totalRosters;

    task.status = 'CLEAN';
    task.currentRosterIndex = nextIndex;
    task.lastCleanedAt = new Date().toISOString();
    task.lastCleanedByName = member ? member.name : '室友';

    this.notify();
    return task;
  }

  subscribeToChanges(dormId: string, onChange: () => void): () => void {
    this.listeners.push(onChange);
    return () => {
      this.listeners = this.listeners.filter((fn) => fn !== onChange);
    };
  }
}

export const mockDataProvider = new MockDataProvider();
