// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - Supabase 真实云端数据提供者
// ==============================================================================

import { IDataProvider } from './dataProvider';
import { getSupabaseClient } from './supabaseClient';
import {
  DormGroup,
  Member,
  Task,
  Poll,
  CleaningLog,
  VoteDecision,
  TaskRosterItem,
  PollVote,
} from '../types';

export class SupabaseDataProvider implements IDataProvider {
  private get client() {
    const sb = getSupabaseClient();
    if (!sb) {
      throw new Error('Supabase 尚未配置，请在 src/config.ts 中填写 URL 和 ANON KEY');
    }
    return sb;
  }

  async joinOrCreateDorm(params: {
    dormName?: string;
    dormCode: string;
    memberName: string;
    pinCode: string;
    isCreating: boolean;
  }): Promise<{ dorm: DormGroup; member: Member }> {
    const sb = this.client;

    if (params.isCreating) {
      // 1. 创建宿舍群组
      const { data: dormData, error: dormErr } = await sb
        .from('dorm_groups')
        .insert({
          name: params.dormName || '我的寝室',
          code: params.dormCode.toUpperCase(),
        })
        .select()
        .single();

      if (dormErr) throw new Error(`创建宿舍失败: ${dormErr.message}`);

      // 2. 创建舍长成员
      const { data: memberData, error: memErr } = await sb
        .from('members')
        .insert({
          dorm_id: dormData.id,
          name: params.memberName,
          pin_code: params.pinCode,
          role: 'LEADER',
          avatar_color: '#2563EB',
        })
        .select()
        .single();

      if (memErr) throw new Error(`创建舍长失败: ${memErr.message}`);

      // 3. 回填宿舍 leader_id
      await sb.from('dorm_groups').update({ leader_id: memberData.id }).eq('id', dormData.id);

      // 4. 默认创建两个典型清洁任务
      const defaultTasks = [
        {
          dorm_id: dormData.id,
          title: '卫生间与马桶深度清洁',
          description: '洗手台、马桶刷洗与地面除渍',
        },
        {
          dorm_id: dormData.id,
          title: '公共区域地漏与洗漱台',
          description: '清理毛发、刷洗水槽污垢',
        },
      ];
      for (const t of defaultTasks) {
        const { data: tData } = await sb.from('tasks').insert(t).select().single();
        if (tData) {
          await sb.from('task_rosters').insert({
            task_id: tData.id,
            member_id: memberData.id,
            order_index: 0,
          });
        }
      }

      return {
        dorm: {
          id: dormData.id,
          name: dormData.name,
          code: dormData.code,
          leaderId: memberData.id,
          createdAt: dormData.created_at,
        },
        member: {
          id: memberData.id,
          dormId: memberData.dorm_id,
          name: memberData.name,
          pinCode: memberData.pin_code,
          role: 'LEADER',
          avatarColor: memberData.avatar_color,
          createdAt: memberData.created_at,
        },
      };
    } else {
      // 加入已有宿舍
      const { data: dormData, error: dormErr } = await sb
        .from('dorm_groups')
        .select('*')
        .eq('code', params.dormCode.toUpperCase())
        .single();

      if (dormErr || !dormData) {
        throw new Error('未找到该邀请码对应的宿舍，请核对后重试');
      }

      // 查询是否已有此人
      const { data: existingMembers } = await sb
        .from('members')
        .select('*')
        .eq('dorm_id', dormData.id)
        .eq('name', params.memberName);

      if (existingMembers && existingMembers.length > 0) {
        const found = existingMembers[0];
        if (found.pin_code && found.pin_code !== params.pinCode) {
          throw new Error('PIN 密码不匹配');
        }
        return {
          dorm: {
            id: dormData.id,
            name: dormData.name,
            code: dormData.code,
            leaderId: dormData.leader_id,
            createdAt: dormData.created_at,
          },
          member: {
            id: found.id,
            dormId: found.dorm_id,
            name: found.name,
            pinCode: found.pin_code,
            role: found.role,
            avatarColor: found.avatar_color,
            createdAt: found.created_at,
          },
        };
      }

      // 注册新成员
      const colors = ['#EC4899', '#8B5CF6', '#10B981', '#F59E0B', '#06B6D4'];
      const avatarColor = colors[Math.floor(Math.random() * colors.length)];

      const { data: newMem, error: newMemErr } = await sb
        .from('members')
        .insert({
          dorm_id: dormData.id,
          name: params.memberName,
          pin_code: params.pinCode,
          role: 'MEMBER',
          avatar_color: avatarColor,
        })
        .select()
        .single();

      if (newMemErr) throw new Error(`加入宿舍失败: ${newMemErr.message}`);

      // 自动追加到所有排班队尾
      const { data: taskList } = await sb.from('tasks').select('id').eq('dorm_id', dormData.id);
      if (taskList) {
        for (const t of taskList) {
          const { count } = await sb
            .from('task_rosters')
            .select('*', { count: 'exact', head: true })
            .eq('task_id', t.id);
          await sb.from('task_rosters').insert({
            task_id: t.id,
            member_id: newMem.id,
            order_index: count || 0,
          });
        }
      }

      return {
        dorm: {
          id: dormData.id,
          name: dormData.name,
          code: dormData.code,
          leaderId: dormData.leader_id,
          createdAt: dormData.created_at,
        },
        member: {
          id: newMem.id,
          dormId: newMem.dorm_id,
          name: newMem.name,
          pinCode: newMem.pin_code,
          role: 'MEMBER',
          avatarColor: newMem.avatar_color,
          createdAt: newMem.created_at,
        },
      };
    }
  }

  async getDormDetails(dormId: string): Promise<{
    dorm: DormGroup;
    members: Member[];
    tasks: Task[];
    logs: CleaningLog[];
  }> {
    const sb = this.client;

    // 1. 获取宿舍详情
    const { data: dormRow } = await sb.from('dorm_groups').select('*').eq('id', dormId).single();
    if (!dormRow) throw new Error('宿舍不存在');

    // 2. 获取成员
    const { data: memberRows } = await sb
      .from('members')
      .select('*')
      .eq('dorm_id', dormId)
      .order('created_at', { ascending: true });

    const members: Member[] = (memberRows || []).map((m) => ({
      id: m.id,
      dormId: m.dorm_id,
      name: m.name,
      pinCode: m.pin_code,
      role: m.role,
      avatarColor: m.avatar_color || '#3B82F6',
      expoPushToken: m.expo_push_token,
      createdAt: m.created_at,
    }));

    // 3. 获取任务列表与排班
    const { data: taskRows } = await sb.from('tasks').select('*').eq('dorm_id', dormId);

    const tasks: Task[] = [];
    for (const t of taskRows || []) {
      const { data: rosterRows } = await sb
        .from('task_rosters')
        .select('*')
        .eq('task_id', t.id)
        .order('order_index', { ascending: true });

      const rosters: TaskRosterItem[] = (rosterRows || []).map((r) => {
        const m = members.find((item) => item.id === r.member_id);
        return {
          id: r.id,
          taskId: r.task_id,
          memberId: r.member_id,
          memberName: m ? m.name : '未知室友',
          orderIndex: r.order_index,
          avatarColor: m ? m.avatarColor : '#64748B',
        };
      });

      // 检查当前进行中的投票
      const { data: activePollRows } = await sb
        .from('polls')
        .select('*')
        .eq('task_id', t.id)
        .eq('status', 'ACTIVE')
        .order('created_at', { ascending: false })
        .limit(1);

      let activePoll: Poll | undefined = undefined;
      if (activePollRows && activePollRows.length > 0) {
        const p = activePollRows[0];
        const { data: voteRows } = await sb.from('poll_votes').select('*').eq('poll_id', p.id);

        const votes: PollVote[] = (voteRows || []).map((v) => {
          const voter = members.find((m) => m.id === v.member_id);
          return {
            id: v.id,
            pollId: v.poll_id,
            memberId: v.member_id,
            memberName: voter ? voter.name : '室友',
            decision: v.decision,
            createdAt: v.created_at,
          };
        });

        const initMem = members.find((m) => m.id === p.initiator_id);
        const tgtMem = members.find((m) => m.id === p.target_member_id);

        activePoll = {
          id: p.id,
          dormId: p.dorm_id,
          taskId: p.task_id,
          taskTitle: t.title,
          initiatorId: p.initiator_id,
          initiatorName: initMem ? initMem.name : '室友',
          targetMemberId: p.target_member_id,
          targetMemberName: tgtMem ? tgtMem.name : '当班人',
          reason: p.reason,
          status: p.status,
          createdAt: p.created_at,
          votes,
          agreeCount: votes.filter((v) => v.decision === 'AGREE').length,
          disagreeCount: votes.filter((v) => v.decision === 'DISAGREE').length,
          threshold: Math.ceil(members.length / 2),
        };
      }

      const cleaner = members.find((m) => m.id === t.last_cleaned_by);
      tasks.push({
        id: t.id,
        dormId: t.dorm_id,
        title: t.title,
        description: t.description || '',
        status: t.status,
        currentRosterIndex: t.current_roster_index || 0,
        lastCleanedAt: t.last_cleaned_at,
        lastCleanedByName: cleaner ? cleaner.name : undefined,
        rosters,
        activePoll,
      });
    }

    // 4. 获取历史打扫记录
    const { data: logRows } = await sb
      .from('cleaning_logs')
      .select('*, tasks(title), members(name)')
      .order('cleaned_at', { ascending: false })
      .limit(20);

    const logs: CleaningLog[] = (logRows || []).map((l: any) => ({
      id: l.id,
      taskId: l.task_id,
      taskTitle: l.tasks?.title || '日常打扫',
      memberId: l.member_id,
      memberName: l.members?.name || '室友',
      cleanedAt: l.cleaned_at,
      note: l.note,
    }));

    return {
      dorm: {
        id: dormRow.id,
        name: dormRow.name,
        code: dormRow.code,
        leaderId: dormRow.leader_id,
        webhookUrl: dormRow.webhook_url,
        createdAt: dormRow.created_at,
      },
      members,
      tasks,
      logs,
    };
  }

  async createTask(params: {
    dormId: string;
    title: string;
    description: string;
    rosterMemberIds: string[];
  }): Promise<Task> {
    const sb = this.client;
    const { data: tData, error: tErr } = await sb
      .from('tasks')
      .insert({
        dorm_id: params.dormId,
        title: params.title,
        description: params.description,
        status: 'CLEAN',
        current_roster_index: 0,
      })
      .select()
      .single();

    if (tErr) throw new Error(`创建任务失败: ${tErr.message}`);

    // 批量插入排班
    const rosterInserts = params.rosterMemberIds.map((mId, index) => ({
      task_id: tData.id,
      member_id: mId,
      order_index: index,
    }));

    await sb.from('task_rosters').insert(rosterInserts);

    return {
      id: tData.id,
      dormId: tData.dorm_id,
      title: tData.title,
      description: tData.description,
      status: 'CLEAN',
      currentRosterIndex: 0,
      rosters: [],
    };
  }

  async updateTaskRoster(taskId: string, memberIdsInOrder: string[]): Promise<void> {
    const sb = this.client;
    // 删除原有排班
    await sb.from('task_rosters').delete().eq('task_id', taskId);

    // 重新排序写入
    const rosterInserts = memberIdsInOrder.map((mId, index) => ({
      task_id: taskId,
      member_id: mId,
      order_index: index,
    }));

    await sb.from('task_rosters').insert(rosterInserts);
  }

  async createPoll(params: {
    dormId: string;
    taskId: string;
    initiatorId: string;
    reason?: string;
  }): Promise<Poll> {
    const sb = this.client;
    // 获取当班人
    const { data: task } = await sb.from('tasks').select('*').eq('id', params.taskId).single();
    const { data: rosters } = await sb
      .from('task_rosters')
      .select('*')
      .eq('task_id', params.taskId)
      .order('order_index', { ascending: true });

    const currentRoster = rosters?.[task?.current_roster_index || 0] || rosters?.[0];
    if (!currentRoster) throw new Error('排班未初始化');

    // 插入 poll
    const { data: pollData, error: pErr } = await sb
      .from('polls')
      .insert({
        dorm_id: params.dormId,
        task_id: params.taskId,
        initiator_id: params.initiatorId,
        target_member_id: currentRoster.member_id,
        reason: params.reason || '感觉有点脏了，发起投票',
        status: 'ACTIVE',
      })
      .select()
      .single();

    if (pErr) throw new Error(`发起投票失败: ${pErr.message}`);

    // 发起人投赞成票（触发器会自动检查是否立即触发阈值）
    await sb.from('poll_votes').insert({
      poll_id: pollData.id,
      member_id: params.initiatorId,
      decision: 'AGREE',
    });

    // 任务状态改为 VOTING
    await sb.from('tasks').update({ status: 'VOTING' }).eq('id', params.taskId);

    // 重新查询最新状态
    const { data: updatedPoll } = await sb.from('polls').select('*').eq('id', pollData.id).single();

    return {
      id: updatedPoll.id,
      dormId: updatedPoll.dorm_id,
      taskId: updatedPoll.task_id,
      taskTitle: task.title,
      initiatorId: updatedPoll.initiator_id,
      initiatorName: '',
      targetMemberId: updatedPoll.target_member_id,
      targetMemberName: '',
      reason: updatedPoll.reason,
      status: updatedPoll.status,
      createdAt: updatedPoll.created_at,
      votes: [],
      agreeCount: 1,
      disagreeCount: 0,
      threshold: 2,
    };
  }

  async castVote(params: {
    pollId: string;
    memberId: string;
    decision: VoteDecision;
  }): Promise<{ poll: Poll; task: Task }> {
    const sb = this.client;
    // 写入选票（数据库触发器 trigger_tally_votes 将自动裁决）
    await sb.from('poll_votes').upsert(
      {
        poll_id: params.pollId,
        member_id: params.memberId,
        decision: params.decision,
      },
      { onConflict: 'poll_id,member_id' }
    );

    const { data: poll } = await sb.from('polls').select('*').eq('id', params.pollId).single();
    const { data: task } = await sb.from('tasks').select('*').eq('id', poll.task_id).single();

    return {
      poll: poll as any,
      task: task as any,
    };
  }

  async leaderForceResolvePoll(params: {
    pollId: string;
    leaderId: string;
    approve: boolean;
  }): Promise<{ poll: Poll; task: Task }> {
    const sb = this.client;
    const nextStatus = params.approve ? 'APPROVED' : 'REJECTED';
    const taskStatus = params.approve ? 'PENDING_CLEAN' : 'CLEAN';

    const { data: poll } = await sb
      .from('polls')
      .update({ status: nextStatus, resolved_at: new Date().toISOString() })
      .eq('id', params.pollId)
      .select()
      .single();

    const { data: task } = await sb
      .from('tasks')
      .update({ status: taskStatus })
      .eq('id', poll.task_id)
      .select()
      .single();

    return {
      poll: poll as any,
      task: task as any,
    };
  }

  async completeCleaning(params: {
    taskId: string;
    memberId: string;
    note?: string;
  }): Promise<Task> {
    const sb = this.client;
    // 调用数据库存储过程完成打扫并轮转指针
    const { error } = await sb.rpc('complete_cleaning', {
      p_task_id: params.taskId,
      p_member_id: params.memberId,
      p_note: params.note || '',
    });

    if (error) {
      throw new Error(`更新打扫状态失败: ${error.message}`);
    }

    const { data: task } = await sb.from('tasks').select('*').eq('id', params.taskId).single();
    return task as any;
  }

  subscribeToChanges(dormId: string, onChange: () => void): () => void {
    const sb = this.client;
    const channel = sb
      .channel(`dorm-realtime-${dormId}`)
      .on('postgres_changes', { event: '*', schema: 'public' }, () => {
        onChange();
      })
      .subscribe();

    return () => {
      sb.removeChannel(channel);
    };
  }
}

export const supabaseDataProvider = new SupabaseDataProvider();
