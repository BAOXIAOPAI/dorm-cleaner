import { IDataProvider } from './dataProvider';
import { getSupabaseClient } from './supabaseClient';
import { DormGroup, Member, Task, Poll, CleaningLog, VoteDecision } from '../types';
import { diagnosticCode } from '../utils/diagnosticsCore';

type DormDetails = { dorm: DormGroup; members: Member[]; tasks: Task[]; logs: CleaningLog[] };
type Identity = { dorm: DormGroup; member: Member };
const cloudError = (error: { message: string }, message = error.message) =>
  Object.assign(new Error(message), { code: diagnosticCode(error) });

export class SupabaseDataProvider implements IDataProvider {
  private get client() {
    const client = getSupabaseClient();
    if (!client) throw new Error('尚未配置 Supabase，请先使用本机模式');
    return client;
  }

  private async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw cloudError(error);
    if (!data) throw Object.assign(new Error('服务器未返回数据，请稍后重试'), { code: 'INVALID_RESPONSE' });
    // PIN 错误以业务结果返回，使数据库中的尝试次数和锁定时间能够提交。
    if (typeof data.error === 'string') throw new Error(data.error);
    return data as T;
  }

  async joinOrCreateDorm(params: {
    dormName?: string;
    dormCode: string;
    memberName: string;
    pinCode: string;
    isCreating: boolean;
  }): Promise<Identity> {
    const { data, error } = await this.client.auth.getSession();
    if (error) throw cloudError(error);
    if (!data.session) {
      const result = await this.client.auth.signInAnonymously();
      if (result.error) {
        const code = diagnosticCode(result.error);
        const reason = code === 'NETWORK' ? '当前网络未能连接云端登录服务，请稍后重试'
          : code === 'HTTP429' || code === 'RATE_LIMITED' ? '请求过于频繁，请稍后重试'
          : code === 'HTTP401' || code === 'HTTP403' || code === 'PERMISSION' ? '云端登录被拒绝，请联系开发者核对服务设置'
          : '请稍后重试，并导出诊断日志反馈';
        throw cloudError(result.error, `无法建立云端登录：${reason}（错误码：${code}）`);
      }
    }
    return this.rpc<Identity>('join_or_create_dorm', {
      p_dorm_name: params.dormName || '',
      p_dorm_code: params.dormCode.trim().toUpperCase(),
      p_member_name: params.memberName.trim(),
      p_pin: params.pinCode,
      p_is_creating: params.isCreating,
    });
  }

  async restoreSession(session: { dormId: string; memberId: string }): Promise<Identity | null> {
    const { data, error } = await this.client.auth.getSession();
    if (error) throw cloudError(error);
    if (!data.session) return null;
    // 查询同时受 RLS 和 auth_user_id 过滤保护，不使用 PIN 重放登录。
    const result = await this.client.from('members').select('id')
      .eq('id', session.memberId).eq('dorm_id', session.dormId)
      .eq('auth_user_id', data.session.user.id).maybeSingle();
    if (result.error) throw cloudError(result.error);
    if (!result.data) return null;
    const details = await this.getDormDetails(session.dormId);
    const member = details.members.find((item) => item.id === session.memberId);
    return member ? { dorm: details.dorm, member } : null;
  }

  async logout(): Promise<void> {
    const { error } = await this.client.auth.signOut({ scope: 'local' });
    if (error) throw cloudError(error);
  }

  getDormDetails(dormId: string): Promise<DormDetails> {
    // RPC 在一次事务快照中读取数据，并清理本宿舍已超时投票。
    return this.rpc<DormDetails>('get_dorm_details', { p_dorm_id: dormId });
  }

  createTask(params: {
    dormId: string; title: string; description: string; rosterMemberIds: string[]; actorId: string;
  }): Promise<Task> {
    return this.rpc<Task>('create_cleaning_task', {
      p_dorm_id: params.dormId, p_actor_id: params.actorId,
      p_title: params.title, p_description: params.description,
      p_member_ids: params.rosterMemberIds,
    });
  }

  async updateTaskRoster(taskId: string, memberIdsInOrder: string[], actorId: string): Promise<void> {
    await this.rpc<Task>('update_task_roster', {
      p_task_id: taskId, p_member_ids: memberIdsInOrder, p_actor_id: actorId,
    });
  }

  createPoll(params: { dormId: string; taskId: string; initiatorId: string; reason?: string }): Promise<Poll> {
    return this.rpc<Poll>('create_cleaning_poll', {
      p_dorm_id: params.dormId, p_task_id: params.taskId,
      p_actor_id: params.initiatorId, p_reason: params.reason || '感觉有点脏了，发起大家投票',
    });
  }

  castVote(params: { pollId: string; memberId: string; decision: VoteDecision }): Promise<{ poll: Poll; task: Task }> {
    return this.rpc('cast_cleaning_vote', {
      p_poll_id: params.pollId, p_actor_id: params.memberId, p_decision: params.decision,
    });
  }

  leaderForceResolvePoll(params: { pollId: string; leaderId: string; approve: boolean }): Promise<{ poll: Poll; task: Task }> {
    return this.rpc('resolve_cleaning_poll', {
      p_poll_id: params.pollId, p_actor_id: params.leaderId, p_approve: params.approve,
    });
  }

  completeCleaning(params: { taskId: string; memberId: string; note?: string }): Promise<Task> {
    return this.rpc('complete_cleaning', {
      p_task_id: params.taskId, p_actor_id: params.memberId, p_note: params.note || '',
    });
  }

  subscribeToChanges(dormId: string, onChange: () => void): () => void {
    const client = this.client;
    let active = true;
    const notify = () => { if (active) onChange(); };
    const channel = client.channel(`dorm-${dormId}-${Date.now()}`, {
      config: { postgres_changes_options: { wait: true, timeout: 15000 } },
    });
    // 每次投票会更新 polls；排班和完成清洁会更新 tasks。RLS 进一步约束可见行。
    for (const table of ['members', 'tasks', 'polls']) {
      channel.on('postgres_changes', {
        event: '*', schema: 'public', table, filter: `dorm_id=eq.${dormId}`,
      }, notify);
    }
    channel.on('postgres_changes', {
      event: '*', schema: 'public', table: 'dorm_groups', filter: `id=eq.${dormId}`,
    }, notify).subscribe((status) => {
      // 初次订阅和重连就绪后补拉，覆盖断线期间或订阅建立前遗漏的变化。
      if (status === 'SUBSCRIBED') notify();
    });
    return () => {
      if (!active) return;
      active = false;
      void client.removeChannel(channel);
    };
  }
}

export const supabaseDataProvider = new SupabaseDataProvider();
