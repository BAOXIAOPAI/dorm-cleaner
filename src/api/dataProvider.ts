// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 数据提供者统一接口 (IDataProvider)
// ==============================================================================

import { DormGroup, Member, Task, Poll, CleaningLog, VoteDecision } from '../types';

export interface IDataProvider {
  restoreSession(session: { dormId: string; memberId: string }): Promise<{
    dorm: DormGroup;
    member: Member;
  } | null>;
  switchDemoMember?(dormId: string, memberId: string): Promise<{ dorm: DormGroup; member: Member }>;
  logout?(): Promise<void>;
  // 认证与群组
  joinOrCreateDorm(params: {
    dormName?: string;
    dormCode: string;
    memberName: string;
    pinCode: string;
    isCreating: boolean;
  }): Promise<{ dorm: DormGroup; member: Member }>;

  getDormDetails(dormId: string, options?: { force?: boolean }): Promise<{
    dorm: DormGroup;
    members: Member[];
    tasks: Task[];
    logs: CleaningLog[];
  }>;

  // 任务管理
  createTask(params: {
    dormId: string;
    actorId: string;
    title: string;
    description: string;
    rosterMemberIds: string[];
  }): Promise<Task>;

  updateTaskRoster(taskId: string, memberIdsInOrder: string[], actorId: string): Promise<void>;

  // 投票系统
  createPoll(params: {
    dormId: string;
    taskId: string;
    initiatorId: string;
    reason?: string;
  }): Promise<Poll>;

  castVote(params: {
    pollId: string;
    memberId: string;
    decision: VoteDecision;
  }): Promise<{ poll: Poll; task: Task }>;

  leaderForceResolvePoll(params: {
    pollId: string;
    leaderId: string;
    approve: boolean;
  }): Promise<{ poll: Poll; task: Task }>;

  // 打扫履约
  completeCleaning(params: {
    taskId: string;
    memberId: string;
    note?: string;
  }): Promise<Task>;

  // 实时订阅（可选）
  subscribeToChanges?(dormId: string, onChange: () => void): () => void;
}
