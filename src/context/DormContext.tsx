import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { AppState } from 'react-native';
import { DormGroup, Member, Task, CleaningLog, VoteDecision, Poll } from '../types';
import { getDataProvider, isCloudConfigured } from '../api';
import { APP_CONFIG } from '../config';
import { StorageService } from '../utils/storage';
import { sendLocalCleaningNotification } from '../utils/notification';
import { bindDiagnosticRecorder, setDiagnosticIdentity } from '../utils/diagnostics';
import type { DiagnosticCategory } from '../utils/diagnosticsCore';
import { startRemotePushSession, stopRemotePushSession } from '../utils/pushRuntime';
import { activateIdentity, logoutIdentity, SessionLifecycle } from './sessionLifecycle';

type Identity = { dorm: DormGroup; member: Member };
type JoinParams = { dormName?: string; dormCode: string; memberName: string; pinCode: string; isCreating: boolean };

interface DormContextType {
  currentDorm: DormGroup | null;
  currentMember: Member | null;
  members: Member[];
  tasks: Task[];
  logs: CleaningLog[];
  isLoading: boolean;
  isBootstrapping: boolean;
  lastSyncedAt: number | null;
  error: string | null;
  isMockMode: boolean;
  activePolls: Poll[];
  retryStartup: () => Promise<void>;
  joinOrCreateDorm: (params: JoinParams) => Promise<void>;
  switchDemoMember: (memberId: string) => Promise<void>;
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
const messageOf = (err: unknown) => err instanceof Error ? err.message : '操作失败，请重试';

export const DormProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const provider = useMemo(() => getDataProvider(), []);
  const isMockMode = !isCloudConfigured();
  const [currentDorm, setCurrentDorm] = useState<DormGroup | null>(null);
  const [currentMember, setCurrentMember] = useState<Member | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [logs, setLogs] = useState<CleaningLog[]>([]);
  const [pendingRequests, setPendingRequests] = useState(0);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const identityRef = useRef<Identity | null>(null);
  const generation = useRef(0);
  const refreshSequence = useRef(0);
  const pendingTasks = useRef(new Set<string>());
  const identityTransition = useRef(false);
  const sessionWarning = useRef<string | null>(null);

  const applyDetails = useCallback((details: Awaited<ReturnType<typeof provider.getDormDetails>>, member: Member, notify: boolean) => {
    const updatedMember = details.members.find((item) => item.id === member.id);
    if (!updatedMember) throw new Error('当前身份已失效，请退出后重新登录');
    identityRef.current = { dorm: details.dorm, member: updatedMember };
    setDiagnosticIdentity({ mode: isMockMode ? 'mock' : 'cloud', dormId: details.dorm.id, memberId: updatedMember.id });
    setCurrentDorm(details.dorm); setCurrentMember(updatedMember);
    setMembers(details.members); setTasks(details.tasks); setLogs(details.logs); setError(sessionWarning.current);
    setLastSyncedAt(Date.now());
    const nextPending = new Set<string>();
    for (const task of details.tasks) {
      if (task.status !== 'PENDING_CLEAN') continue;
      nextPending.add(task.id);
      if (!isMockMode || !notify || pendingTasks.current.has(task.id)) continue;
      const target = task.rosters[task.currentRosterIndex];
      // 本地提醒仅发给当班人。群通知应由服务器统一发送。
      if (target?.memberId === updatedMember.id) {
        void sendLocalCleaningNotification({ taskTitle: task.title, targetMemberName: target.memberName, isCurrentUser: true });
      }
    }
    pendingTasks.current = nextPending;
  }, [isMockMode]);

  const synchronize = useCallback(async (force = false) => {
    if (identityTransition.current) return;
    const identity = identityRef.current;
    if (!identity) return;
    const version = generation.current;
    const request = ++refreshSequence.current;
    const record = bindDiagnosticRecorder();
    setPendingRequests((count) => count + 1);
    try {
      const details = await provider.getDormDetails(identity.dorm.id, { force });
      if (version === generation.current && request === refreshSequence.current) applyDetails(details, identity.member, true);
    } catch (err) {
      if (version === generation.current && request === refreshSequence.current) {
        // Several consumers can await the same failed snapshot; record it once.
        void record('sync', err); setError(messageOf(err));
      }
    } finally { setPendingRequests((count) => count - 1); }
  }, [provider, applyDetails]);
  const refreshData = useCallback(() => synchronize(true), [synchronize]);

  const clearIdentity = useCallback(() => {
    identityRef.current = null; pendingTasks.current.clear(); sessionWarning.current = null;
    setDiagnosticIdentity(null);
    setCurrentDorm(null); setCurrentMember(null); setMembers([]); setTasks([]); setLogs([]); setError(null);
    setLastSyncedAt(null);
  }, []);

  const sessionLifecycle = useMemo<SessionLifecycle>(() => ({
    load: (identity) => provider.getDormDetails(identity.dorm.id),
    apply: (details, identity) => {
      pendingTasks.current.clear();
      sessionWarning.current = null;
      applyDetails(details, identity.member, false);
    },
    restore: async (identity) => {
      const record = bindDiagnosticRecorder();
      try { return await provider.restoreSession({ dormId: identity.dorm.id, memberId: identity.member.id }); }
      catch (err) { void record('auth', err); throw err; }
    },
    clear: clearIdentity,
    persist: async (identity) => {
      const record = bindDiagnosticRecorder();
      try {
        await StorageService.saveSession({ dormId: identity.dorm.id, memberId: identity.member.id, mode: isMockMode ? 'mock' : 'cloud' });
      } catch (err) { void record('storage', err, { code: 'STORAGE' }); throw err; }
    },
    clearPersisted: async () => {
      const record = bindDiagnosticRecorder();
      try { await StorageService.clearSession(); }
      catch (err) { void record('storage', err, { code: 'STORAGE' }); throw err; }
    },
    persistenceFailed: () => {
      sessionWarning.current = '已进入但未能保存登录状态，下次请重新登录';
      setError(sessionWarning.current);
    },
  }), [provider, isMockMode, applyDetails, clearIdentity]);

  const activate = useCallback(async (identity: Identity) => {
    await activateIdentity(sessionLifecycle, identity, identityRef.current);
  }, [sessionLifecycle]);

  const beginIdentityTransition = () => {
    if (identityTransition.current) throw new Error('身份正在切换，请稍后重试');
    identityTransition.current = true;
    generation.current++;
  };

  const retryStartup = useCallback(async () => {
    if (identityTransition.current) return;
    identityTransition.current = true;
    generation.current++;
    setIsBootstrapping(true); setError(null);
    const record = bindDiagnosticRecorder();
    try {
      const saved = await StorageService.getSession();
      if (saved?.mode === (isMockMode ? 'mock' : 'cloud')) {
        const identity = await provider.restoreSession(saved);
        if (identity) await activate(identity);
        else await StorageService.clearSession();
      }
    } catch (err) {
      void record('startup', err);
      // 网络或存储故障时保留会话，允许重试，避免被静默登出。
      setError(messageOf(err));
    } finally { identityTransition.current = false; setIsBootstrapping(false); }
  }, [provider, isMockMode, activate]);

  useEffect(() => { void retryStartup(); }, [retryStartup]);
  const dormId = currentDorm?.id;
  const memberId = currentMember?.id;
  useEffect(() => {
    if (!dormId || !memberId) return;
    const unsubscribe = provider.subscribeToChanges?.(dormId, () => { void synchronize(); });
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') void synchronize(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') void synchronize(); }, (APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST) ? 60000 : 30000);
    return () => { unsubscribe?.(); foreground.remove(); clearInterval(timer); };
  }, [provider, dormId, memberId, synchronize]);

  const joinOrCreateDorm = async (params: JoinParams) => {
    beginIdentityTransition();
    setPendingRequests((count) => count + 1);
    const record = bindDiagnosticRecorder();
    try { await activate(await provider.joinOrCreateDorm(params)); }
    catch (err) { void record('auth', err); throw err; }
    finally { identityTransition.current = false; setPendingRequests((count) => count - 1); }
  };
  const switchDemoMember = async (nextMemberId: string) => {
    const identity = identityRef.current;
    if (!isMockMode || !identity || !provider.switchDemoMember) throw new Error('当前宿舍不支持演示身份切换');
    beginIdentityTransition();
    setPendingRequests((count) => count + 1);
    const record = bindDiagnosticRecorder();
    try { await activate(await provider.switchDemoMember(identity.dorm.id, nextMemberId)); }
    catch (err) { void record('auth', err); throw err; }
    finally { identityTransition.current = false; setPendingRequests((count) => count - 1); }
  };
  const logout = async () => {
    beginIdentityTransition();
    setPendingRequests((count) => count + 1);
    const record = bindDiagnosticRecorder();
    try {
      await logoutIdentity(sessionLifecycle, identityRef.current, async () => {
        if (!isMockMode) {
          try { await stopRemotePushSession(); }
          catch (err) { void record('notification', err); }
        }
        await provider.logout?.();
      });
    } catch (err) {
      void record('auth', err);
      const restored = identityRef.current;
      if (!isMockMode && restored) {
        void startRemotePushSession({ dormId: restored.dorm.id, memberId: restored.member.id })
          .catch((pushError) => { void record('notification', pushError); });
      }
      throw err;
    } finally { identityTransition.current = false; setPendingRequests((count) => count - 1); }
  };
  const requireIdentity = () => {
    if (identityTransition.current) throw new Error('身份正在切换，请稍后重试');
    if (!identityRef.current) throw new Error('请先进入宿舍');
    return identityRef.current;
  };
  const runMutation = async (category: DiagnosticCategory, operation: () => Promise<unknown>) => {
    const record = bindDiagnosticRecorder();
    try { await operation(); }
    catch (err) { void record(category, err); throw err; }
    await refreshData();
  };
  const startDirtyPoll = async (taskId: string, reason?: string) => {
    const { dorm, member } = requireIdentity();
    await runMutation('poll', () => provider.createPoll({ dormId: dorm.id, taskId, initiatorId: member.id, reason }));
  };
  const castVote = async (pollId: string, decision: VoteDecision) => {
    const { member } = requireIdentity();
    await runMutation('poll', () => provider.castVote({ pollId, memberId: member.id, decision }));
  };
  const leaderResolvePoll = async (pollId: string, approve: boolean) => {
    const { member } = requireIdentity();
    if (member.role !== 'LEADER') throw new Error('只有舍长可以裁决投票');
    await runMutation('poll', () => provider.leaderForceResolvePoll({ pollId, leaderId: member.id, approve }));
  };
  const completeCleaning = async (taskId: string, note?: string) => {
    const { member } = requireIdentity();
    await runMutation('task', () => provider.completeCleaning({ taskId, memberId: member.id, note }));
  };
  const createTask = async (title: string, description: string, rosterMemberIds: string[]) => {
    const { dorm, member } = requireIdentity();
    await runMutation('task', () => provider.createTask({ dormId: dorm.id, actorId: member.id, title, description, rosterMemberIds }));
  };
  const updateRoster = async (taskId: string, memberIdsInOrder: string[]) => {
    const { member } = requireIdentity();
    await runMutation('task', () => provider.updateTaskRoster(taskId, memberIdsInOrder, member.id));
  };

  return <DormContext.Provider value={{
    currentDorm, currentMember, members, tasks, logs, isLoading: pendingRequests > 0,
    isBootstrapping, lastSyncedAt, error, isMockMode,
    activePolls: tasks.flatMap((task) => task.activePoll?.status === 'ACTIVE' ? [task.activePoll] : []),
    retryStartup, joinOrCreateDorm, switchDemoMember, logout, refreshData,
    startDirtyPoll, castVote, leaderResolvePoll, completeCleaning, createTask, updateRoster,
  }}>{children}</DormContext.Provider>;
};

export const useDorm = (): DormContextType => {
  const value = useContext(DormContext);
  if (!value) throw new Error('useDorm must be used within a DormProvider');
  return value;
};
