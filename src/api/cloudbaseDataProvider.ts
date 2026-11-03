import type { IDataProvider } from './dataProvider';
import type { DormGroup, Member, Task, Poll, CleaningLog } from '../types';
import { CloudBaseHttpError } from './cloudbaseHttpCore';
import { ScopedSync, SyncScopeChangedError } from './scopedSync';
import { parseMessage, isMessageId, MemberMessage } from '../utils/messageCore';

type Identity = { dorm: DormGroup; member: Member };
type Details = { dorm: DormGroup; members: Member[]; tasks: Task[]; logs: CleaningLog[] };
type Messages = { items: MemberMessage[]; unread: number };
type Snapshot = { details: Details; notifications: Messages };
interface BusinessRpcClient {
  ensureSession(): Promise<unknown>;
  recoverSession(): Promise<unknown>;
  logout(): Promise<void>;
  rpc(name: string, args: Record<string, unknown>, options?: { readOnly?: boolean }): Promise<unknown>;
  subscribe?(identity: { dormId: string; memberId: string }, changed: () => void): () => void;
}
const object = (v: unknown): Record<string, unknown> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
function identityOf(raw: unknown): Identity {
  const v = object(raw); const dorm = object(v?.dorm); const member = object(v?.member);
  if (!dorm || !member || !isMessageId(dorm.id) || !isMessageId(member.id) || member.dormId !== dorm.id
    || !['LEADER', 'MEMBER'].includes(String(member.role))) throw new CloudBaseHttpError('INVALID_RESPONSE', 'rpc');
  return { dorm: dorm as unknown as DormGroup, member: member as unknown as Member };
}
function messagesOf(raw: unknown, identity: Identity): Messages {
  const v = object(raw);
  if (!v || !Array.isArray(v.items) || typeof v.unread !== 'number' || !Number.isInteger(v.unread) || v.unread < 0) throw new CloudBaseHttpError('INVALID_RESPONSE', 'rpc');
  let items: MemberMessage[];
  try { items = v.items.map(parseMessage); }
  catch { throw new CloudBaseHttpError('INVALID_RESPONSE', 'rpc'); }
  if (items.some(m => m.memberId !== identity.member.id || m.dormId !== identity.dorm.id)) throw new CloudBaseHttpError('INVALID_RESPONSE', 'rpc');
  return { items, unread: v.unread };
}
function failure(error: unknown, name: string): Error {
  if (!(error instanceof CloudBaseHttpError)) return error instanceof Error ? error : new Error('云端操作失败，请重试');
  const messages: Partial<Record<CloudBaseHttpError['code'], string>> = {
    NETWORK: '暂时无法连接云端，请检查网络后重试', TIMEOUT: '云端响应超时，请刷新确认结果后再操作',
    PERMISSION: '当前登录身份无权操作，请重新登录', HTTP401: '云端会话已失效，请重新登录',
    PIN_INVALID: '昵称已存在，但 PIN 不匹配（连续失败 5 次会锁定 15 分钟）', PIN_LOCKED: 'PIN 尝试过多，请 15 分钟后重试',
    STORAGE: '本机登录记录暂时无法读取或保存，原数据仍保留',
    HTTP429: '请求过于频繁，请稍后重试', RATE_LIMITED: '请求过于频繁，请稍后重试',
    P0001: name === 'join_or_create_dorm' ? '未能进入寝室，请核对邀请码、昵称和 PIN 后重试' : '当前任务状态不支持此操作，请刷新后重试',
  };
  return Object.assign(new Error(messages[error.code] || '云端操作未完成，请稍后重试'), {
    code: ['PIN_INVALID', 'PIN_LOCKED'].includes(error.code) ? 'AUTH_REQUIRED' : error.code === 'CANCELLED' ? 'ABORTED' : error.code,
    status: error.status,
    retryAfterMs: error.retryAfterMs,
  });
}

export class CloudBaseDataProvider implements IDataProvider {
  private identity: Identity | null = null;
  private generation = 0;
  private transitioning = false;
  private stopRealtime?: () => void;
  private readonly realtimeListeners = new Set<() => void>();
  private readonly sync: ScopedSync<Snapshot>;
  constructor(private readonly client: BusinessRpcClient) {
    this.sync = new ScopedSync(async scope => {
      const identity = this.requireIdentity();
      if (scope !== this.scope(identity)) throw new SyncScopeChangedError();
      const raw = object(await this.rpc('sync_dorm', { p_dorm_id: identity.dorm.id, p_member_id: identity.member.id }, true));
      const d = object(raw?.details);
      if (!d || object(d.dorm)?.id !== identity.dorm.id || !Array.isArray(d.members) || !Array.isArray(d.tasks) || !Array.isArray(d.logs)
        || !d.members.some(m => object(m)?.id === identity.member.id)) throw new CloudBaseHttpError('INVALID_RESPONSE', 'rpc');
      return { details: d as unknown as Details, notifications: messagesOf(raw?.notifications, identity) };
    });
  }
  private scope(identity: Identity): string { return `${identity.dorm.id}:${identity.member.id}`; }
  private requireIdentity(): Identity {
    if (!this.identity || this.transitioning) throw new SyncScopeChangedError();
    return this.identity;
  }
  private activate(identity: Identity | null): void {
    this.stopRealtime?.(); this.stopRealtime = undefined;
    this.identity = identity; this.generation++;
    this.sync.activate(identity ? this.scope(identity) : null);
    this.startRealtime();
  }
  private startRealtime(): void {
    const identity = this.identity, generation = this.generation;
    if (!identity || this.transitioning || this.stopRealtime || !this.client.subscribe) return;
    this.stopRealtime = this.client.subscribe({ dormId: identity.dorm.id, memberId: identity.member.id }, () => {
      if (this.transitioning || generation !== this.generation) return;
      this.sync.invalidate();
      for (const listener of this.realtimeListeners) listener();
    });
  }
  private async rpc(name: string, args: Record<string, unknown>, readOnly = false): Promise<unknown> {
    const generation = this.generation;
    try {
      const result = await this.client.rpc(name, args, { readOnly });
      if (generation !== this.generation) throw new SyncScopeChangedError();
      return result;
    } catch (error) { throw failure(error, name); }
  }
  private async write<T>(name: string, args: Record<string, unknown>): Promise<T> {
    this.requireIdentity();
    const result = await this.rpc(name, args);
    this.sync.invalidate(); return result as T;
  }
  private async explicitSession(): Promise<void> {
    try { await this.client.ensureSession(); }
    catch (error) {
      if (error instanceof CloudBaseHttpError && error.phase === 'auth' && ['HTTP400', 'HTTP401'].includes(error.code)) {
        try { await this.client.recoverSession(); } catch (recovery) { throw failure(recovery, 'join_or_create_dorm'); }
      } else throw failure(error, 'join_or_create_dorm');
    }
  }
  async joinOrCreateDorm(params: Parameters<IDataProvider['joinOrCreateDorm']>[0]): Promise<Identity> {
    if (this.transitioning) throw new SyncScopeChangedError();
    this.stopRealtime?.(); this.stopRealtime = undefined;
    this.transitioning = true; this.generation++; this.sync.activate(null);
    try {
      await this.explicitSession();
      const identity = identityOf(await this.rpc('join_or_create_dorm', {
        p_dorm_name: params.dormName || '', p_dorm_code: params.dormCode.trim().toUpperCase(),
        p_member_name: params.memberName.trim(), p_pin: params.pinCode, p_is_creating: params.isCreating,
      }));
      this.activate(identity); return identity;
    } catch (error) { this.sync.activate(this.identity ? this.scope(this.identity) : null); throw error; }
    finally { this.transitioning = false; this.startRealtime(); }
  }
  async restoreSession(saved: { dormId: string; memberId: string }): Promise<Identity | null> {
    const raw = await this.rpc('restore_member_session', { p_dorm_id: saved.dormId, p_member_id: saved.memberId }, true);
    const identity = raw === null ? null : identityOf(raw);
    this.activate(identity); return identity;
  }
  async logout(): Promise<void> {
    await this.explicitSession();
    await this.rpc('logout_member_session', {});
    this.activate(null);
    await this.client.logout();
  }
  async getDormDetails(dormId: string, options?: { force?: boolean }): Promise<Details> {
    const identity = this.requireIdentity();
    if (identity.dorm.id !== dormId) throw new SyncScopeChangedError();
    try { return (await this.sync.read(this.scope(identity), options?.force)).details; }
    catch (error) { throw failure(error, 'sync_dorm'); }
  }
  subscribeToChanges(dormId: string, onChange: () => void): () => void {
    const scoped = () => { if (!this.transitioning && this.identity?.dorm.id === dormId) onChange(); };
    this.realtimeListeners.add(scoped);
    const detach = this.sync.subscribe(scoped);
    // Reconcile even if the connection became ready before the screen subscribed.
    if (this.client.subscribe) void Promise.resolve().then(() => { if (this.realtimeListeners.has(scoped)) scoped(); });
    return () => { this.realtimeListeners.delete(scoped); detach(); };
  }
  async readMessages(dormId: string, memberId: string, options?: { snapshotOnly?: boolean; force?: boolean }): Promise<Messages> {
    const identity = this.requireIdentity();
    if (identity.dorm.id !== dormId || identity.member.id !== memberId) throw new SyncScopeChangedError();
    const scope = this.scope(identity);
    const cached = options?.snapshotOnly ? this.sync.peek(scope) : null;
    try { return (cached || await this.sync.read(scope, options?.force)).notifications; }
    catch (error) { throw failure(error, 'sync_dorm'); }
  }
  async readMessage(id: string, dormId: string, memberId: string): Promise<MemberMessage | null> {
    if (!isMessageId(id)) return null;
    const identity = this.requireIdentity();
    if (identity.dorm.id !== dormId || identity.member.id !== memberId) throw new SyncScopeChangedError();
    const result = messagesOf(await this.rpc('read_member_messages', { p_dorm_id: dormId, p_member_id: memberId, p_notification_id: id }, true), identity);
    return result.items.find(m => m.id === id) || null;
  }
  async markMessageRead(id: string): Promise<void> { await this.write('mark_notification_read', { p_notification_id: id }); }
  // Device/diagnostic RPCs carry their own verified actor arguments and do not refresh the whole dorm.
  callAuxiliary(name: 'register_push_installation' | 'unregister_push_installation' | 'submit_diagnostic_report', args: Record<string, unknown>): Promise<unknown> {
    this.requireIdentity(); return this.rpc(name, args);
  }
  createTask(p: Parameters<IDataProvider['createTask']>[0]): Promise<Task> {
    return this.write('create_cleaning_task', { p_dorm_id: p.dormId, p_actor_id: p.actorId, p_title: p.title, p_description: p.description, p_member_ids: p.rosterMemberIds });
  }
  async updateTaskRoster(taskId: string, ids: string[], actorId: string): Promise<void> {
    await this.write('configure_task_roster', { p_task_id: taskId, p_actor_id: actorId, p_member_ids: ids });
  }
  createPoll(p: Parameters<IDataProvider['createPoll']>[0]): Promise<Poll> {
    return this.write('create_cleaning_poll', { p_dorm_id: p.dormId, p_task_id: p.taskId, p_actor_id: p.initiatorId, p_reason: p.reason || '感觉有点脏了，发起大家投票' });
  }
  castVote(p: Parameters<IDataProvider['castVote']>[0]): Promise<{ poll: Poll; task: Task }> {
    return this.write('cast_cleaning_vote', { p_poll_id: p.pollId, p_actor_id: p.memberId, p_decision: p.decision });
  }
  leaderForceResolvePoll(p: Parameters<IDataProvider['leaderForceResolvePoll']>[0]): Promise<{ poll: Poll; task: Task }> {
    return this.write('resolve_cleaning_poll', { p_poll_id: p.pollId, p_actor_id: p.leaderId, p_approve: p.approve });
  }
  completeCleaning(p: Parameters<IDataProvider['completeCleaning']>[0]): Promise<Task> {
    return this.write('complete_cleaning', { p_task_id: p.taskId, p_actor_id: p.memberId, p_note: p.note || '' });
  }
}
