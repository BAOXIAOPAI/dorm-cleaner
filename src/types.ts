// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 全局类型定义
// ==============================================================================

export type MemberRole = 'LEADER' | 'MEMBER';

export type TaskStatus = 'CLEAN' | 'VOTING' | 'PENDING_CLEAN';

export type PollStatus = 'ACTIVE' | 'APPROVED' | 'REJECTED';

export type VoteDecision = 'AGREE' | 'DISAGREE';

export interface Member {
  id: string;
  dormId: string;
  name: string;
  role: MemberRole;
  avatarColor: string;
  expoPushToken?: string;
  createdAt: string;
}

export interface DormGroup {
  id: string;
  name: string;
  code: string; // 6位邀请码
  leaderId: string;
  webhookUrl?: string;
  createdAt: string;
}

export interface TaskRosterItem {
  id: string;
  taskId: string;
  memberId: string;
  memberName: string;
  orderIndex: number;
  avatarColor: string;
}

export interface PollVote {
  id: string;
  pollId: string;
  memberId: string;
  memberName: string;
  decision: VoteDecision;
  createdAt: string;
}

export interface Poll {
  id: string;
  dormId: string;
  taskId: string;
  taskTitle: string;
  initiatorId: string;
  initiatorName: string;
  targetMemberId: string;
  targetMemberName: string;
  reason: string;
  status: PollStatus;
  createdAt: string;
  resolvedAt?: string;
  expiresAt?: string;
  eligibleMemberIds?: string[];
  votes: PollVote[];
  agreeCount: number;
  disagreeCount: number;
  threshold: number; // 达标门槛 (ceil(total / 2))
}

export interface Task {
  id: string;
  dormId: string;
  title: string;
  description: string;
  status: TaskStatus;
  currentRosterIndex: number;
  lastCleanedAt?: string;
  lastCleanedByName?: string;
  rosters: TaskRosterItem[];
  activePoll?: Poll;
}

export interface CleaningLog {
  id: string;
  taskId: string;
  taskTitle: string;
  memberId: string;
  memberName: string;
  cleanedAt: string;
  note?: string;
}

export interface DormState {
  currentDorm: DormGroup | null;
  currentMember: Member | null;
  members: Member[];
  tasks: Task[];
  logs: CleaningLog[];
  isLoading: boolean;
  isMockMode: boolean;
}
