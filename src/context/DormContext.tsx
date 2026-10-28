// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 全局状态管理 (DormContext)
// ==============================================================================

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { DormGroup, Member, Task, CleaningLog, VoteDecision, Poll } from '../types';
import { getDataProvider, isSupabaseConfigured } from '../api';
import { StorageService } from '../utils/storage';
import { sendLocalCleaningNotification, sendGroupWebhookNotice } from '../utils/notification';

interface DormContextType {
  currentDorm: DormGroup | null;
  currentMember: Member | null;
  members: Member[];
  tasks: Task[];
  logs: CleaningLog[];
  isLoading: boolean;
  isMockMode: boolean;
  activePolls: Poll[];

  // 核心业务操作
  joinOrCreateDorm: (params: {
    dormName?: string;
    dormCode: string;
    memberName: string;
    pinCode: string;
    isCreating: boolean;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshData: () => Promise<void>;
  startDirtyPoll: (taskId: string, reason?: string) => Promise<void>;
  castVote: (pollId: string, decision: VoteDecision) => Promise<void>;
  leaderResolvePoll: (pollId: string, approve: boolean) => Promise<void>;
  completeCleaning: (taskId: string, note?: string) => Promise<void>;
  createTask: (title: string, description: string, rosterMemberIds: string[]) => Promise<void>;
  updateRoster: (taskId: string, memberIdsInOrder: string[]) => Promise<void>;
}

const DormContext = createContext<DormContextType | null>(null);

export const DormProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentDorm, setCurrentDorm] = useState<DormGroup | null>(null);
  const [currentMember, setCurrentMember] = useState<Member | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [logs, setLogs] = useState<CleaningLog[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const prevPendingTasksRef = useRef<Set<string>>(new Set());

  const provider = getDataProvider();
  const isMockMode = !isSupabaseConfigured();

  const refreshData = useCallback(async () => {
    if (!currentDorm) return;
    try {
      const details = await provider.getDormDetails(currentDorm.id);
      setCurrentDorm(details.dorm);
      setMembers(details.members);
      setTasks(details.tasks);
      setLogs(details.logs);

      // 检查是否有新进入 PENDING_CLEAN 状态的任务，触发系统强提醒
      details.tasks.forEach((task) => {
        const wasPending = prevPendingTasksRef.current.has(task.id);
        const isNowPending = task.status === 'PENDING_CLEAN';

        if (!wasPending && isNowPending) {
          const targetRoster = task.rosters[task.currentRosterIndex] || task.rosters[0];
          const isCurrentUser = targetRoster && currentMember?.id === targetRoster.memberId;
          const targetName = targetRoster ? targetRoster.memberName : '室友';

          // 触发安卓本地通知
          sendLocalCleaningNotification({
            taskTitle: task.title,
            targetMemberName: targetName,
            isCurrentUser: Boolean(isCurrentUser),
          });

          // 如果配置了 Webhook，发送群消息
          sendGroupWebhookNotice(details.dorm.webhookUrl, {
            taskTitle: task.title,
            targetMemberName: targetName,
            agreeCount: task.activePoll?.agreeCount || Math.ceil(details.members.length / 2),
            totalMembers: details.members.length,
          });
        }
      });

      // 更新前次待打扫任务集合
      prevPendingTasksRef.current = new Set(
        details.tasks.filter((t) => t.status === 'PENDING_CLEAN').map((t) => t.id)
      );
    } catch (err) {
      console.warn('刷新宿舍数据失败:', err);
    }
  }, [currentDorm, currentMember, provider]);

  // 初始化加载：读取保存的会话，或在 Mock 模式下自动登录预设用户以方便直接体验
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    const bootstrap = async () => {
      setIsLoading(true);
      try {
        const session = await StorageService.getSession();
        if (session) {
          const res = await provider.joinOrCreateDorm({
            dormCode: session.dormCode,
            memberName: session.memberName,
            pinCode: '1234',
            isCreating: false,
          });
          setCurrentDorm(res.dorm);
          setCurrentMember(res.member);
          const details = await provider.getDormDetails(res.dorm.id);
          setMembers(details.members);
          setTasks(details.tasks);
          setLogs(details.logs);
        } else if (isMockMode) {
          // 离线 Mock 模式默认自动进入 602 演示寝室（老王 - 舍长身份）
          const res = await provider.joinOrCreateDorm({
            dormCode: '60201',
            memberName: '老王 (舍长)',
            pinCode: '1234',
            isCreating: false,
          });
          setCurrentDorm(res.dorm);
          setCurrentMember(res.member);
          const details = await provider.getDormDetails(res.dorm.id);
          setMembers(details.members);
          setTasks(details.tasks);
          setLogs(details.logs);
        }
      } catch (e) {
        console.warn('启动恢复会话失败:', e);
      } finally {
        setIsLoading(false);
      }
    };

    bootstrap();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // 监听实时数据变动
  useEffect(() => {
    if (!currentDorm || !provider.subscribeToChanges) return;
    const unsub = provider.subscribeToChanges(currentDorm.id, () => {
      refreshData();
    });
    return unsub;
  }, [currentDorm, provider, refreshData]);

  const joinOrCreateDorm = async (params: {
    dormName?: string;
    dormCode: string;
    memberName: string;
    pinCode: string;
    isCreating: boolean;
  }) => {
    setIsLoading(true);
    try {
      const res = await provider.joinOrCreateDorm(params);
      setCurrentDorm(res.dorm);
      setCurrentMember(res.member);
      await StorageService.saveSession({
        dormId: res.dorm.id,
        memberId: res.member.id,
        dormCode: res.dorm.code,
        memberName: res.member.name,
      });
      const details = await provider.getDormDetails(res.dorm.id);
      setMembers(details.members);
      setTasks(details.tasks);
      setLogs(details.logs);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    await StorageService.clearSession();
    setCurrentDorm(null);
    setCurrentMember(null);
    setTasks([]);
    setMembers([]);
    setLogs([]);
  };

  const startDirtyPoll = async (taskId: string, reason?: string) => {
    if (!currentDorm || !currentMember) return;
    await provider.createPoll({
      dormId: currentDorm.id,
      taskId,
      initiatorId: currentMember.id,
      reason,
    });
    await refreshData();
  };

  const castVote = async (pollId: string, decision: VoteDecision) => {
    if (!currentMember) return;
    await provider.castVote({
      pollId,
      memberId: currentMember.id,
      decision,
    });
    await refreshData();
  };

  const leaderResolvePoll = async (pollId: string, approve: boolean) => {
    if (!currentMember || currentMember.role !== 'LEADER') return;
    await provider.leaderForceResolvePoll({
      pollId,
      leaderId: currentMember.id,
      approve,
    });
    await refreshData();
  };

  const completeCleaning = async (taskId: string, note?: string) => {
    if (!currentMember) return;
    await provider.completeCleaning({
      taskId,
      memberId: currentMember.id,
      note,
    });
    await refreshData();
  };

  const createTask = async (title: string, description: string, rosterMemberIds: string[]) => {
    if (!currentDorm) return;
    await provider.createTask({
      dormId: currentDorm.id,
      title,
      description,
      rosterMemberIds,
    });
    await refreshData();
  };

  const updateRoster = async (taskId: string, memberIdsInOrder: string[]) => {
    await provider.updateTaskRoster(taskId, memberIdsInOrder);
    await refreshData();
  };

  const activePolls = tasks
    .map((t) => t.activePoll)
    .filter((p): p is Poll => Boolean(p && p.status === 'ACTIVE'));

  return (
    <DormContext.Provider
      value={{
        currentDorm,
        currentMember,
        members,
        tasks,
        logs,
        isLoading,
        isMockMode,
        activePolls,
        joinOrCreateDorm,
        logout,
        refreshData,
        startDirtyPoll,
        castVote,
        leaderResolvePoll,
        completeCleaning,
        createTask,
        updateRoster,
      }}
    >
      {children}
    </DormContext.Provider>
  );
};

export const useDorm = (): DormContextType => {
  const ctx = useContext(DormContext);
  if (!ctx) {
    throw new Error('useDorm must be used within a DormProvider');
  }
  return ctx;
};
