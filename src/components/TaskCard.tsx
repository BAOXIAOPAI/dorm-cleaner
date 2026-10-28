// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 任务卡片组件 (TaskCard)
// ==============================================================================

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Task } from '../types';
import { useDorm } from '../context/DormContext';
import { useFeedback } from './FeedbackProvider';
import { Sparkles, AlertCircle, CheckCircle2, Clock, ArrowRight, UserCheck } from 'lucide-react-native';

interface TaskCardProps {
  task: Task;
  onOpenPoll: (task: Task) => void;
}

export const TaskCard: React.FC<TaskCardProps> = ({ task, onOpenPoll }) => {
  const { currentMember, startDirtyPoll, completeCleaning } = useDorm();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { notify, confirm } = useFeedback();

  // 获取当前当班责任人
  const currentRoster = task.rosters[task.currentRosterIndex] || task.rosters[0];
  // 获取下一顺位责任人
  const nextIndex = (task.currentRosterIndex + 1) % Math.max(1, task.rosters.length);
  const nextRoster = task.rosters[nextIndex];

  const isCurrentTarget = currentMember && currentRoster && currentMember.id === currentRoster.memberId;
  const isLeader = currentMember?.role === 'LEADER';

  const handleInitiatePoll = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const accepted = await confirm('发起清洁评议',
        `确定「${task.title}」需要打扫了吗？半数室友赞成或舍长同意后，将由 ${currentRoster?.memberName || '当班人'} 负责。`,
        '发起投票');
      if (accepted) await startDirtyPoll(task.id, '感觉有点脏了，发起大家投票');
    } catch (err) {
      notify('发起失败', err instanceof Error ? err.message : '请重试');
    } finally { setIsSubmitting(false); }
  };

  const handleMarkCleaned = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const accepted = await confirm('确认完成打扫',
        `确认「${task.title}」已打扫干净？完成后将记录本次打扫，并轮到 ${nextRoster?.memberName || '下一位室友'}。`,
        '确认完成');
      if (accepted) await completeCleaning(task.id, '打扫完毕，已经恢复整洁');
    } catch (err) {
      notify('确认失败', err instanceof Error ? err.message : '请重试');
    } finally { setIsSubmitting(false); }
  };

  return (
    <View
      style={[
        styles.card,
        task.status === 'PENDING_CLEAN' && styles.cardPending,
        task.status === 'VOTING' && styles.cardVoting,
      ]}
    >
      {/* 头部：标题与状态标签 */}
      <View style={styles.headerRow}>
        <View style={styles.titleContainer}>
          <Text style={styles.title}>{task.title}</Text>
          {Boolean(task.description) && <Text style={styles.description}>{task.description}</Text>}
        </View>

        {task.status === 'CLEAN' && (
          <View style={[styles.statusTag, styles.statusClean]}>
            <Sparkles size={12} color="#16A34A" />
            <Text style={styles.statusCleanText}>洁净良好</Text>
          </View>
        )}

        {task.status === 'VOTING' && (
          <View style={[styles.statusTag, styles.statusVoting]}>
            <AlertCircle size={12} color="#D97706" />
            <Text style={styles.statusVotingText}>评议投票中</Text>
          </View>
        )}

        {task.status === 'PENDING_CLEAN' && (
          <View style={[styles.statusTag, styles.statusPending]}>
            <AlertCircle size={12} color="#DC2626" />
            <Text style={styles.statusPendingText}>脏污待打扫</Text>
          </View>
        )}
      </View>

      {/* 当班人与排班流转信息 */}
      <View style={styles.rosterSection}>
        <View style={styles.rosterItem}>
          <Text style={styles.rosterLabel}>本轮当班责任人</Text>
          <View style={styles.personRow}>
            <View
              style={[
                styles.avatarBadge,
                { backgroundColor: currentRoster?.avatarColor || '#3B82F6' },
              ]}
            >
              <Text style={styles.avatarLetter}>
                {currentRoster?.memberName.charAt(0) || '?'}
              </Text>
            </View>
            <Text style={styles.personName}>{currentRoster?.memberName || '暂未排班'}</Text>
            {isCurrentTarget && (
              <View style={styles.selfBadge}>
                <Text style={styles.selfBadgeText}>👉 轮到你了</Text>
              </View>
            )}
          </View>
        </View>

        <ArrowRight size={16} color="#CBD5E1" style={{ marginHorizontal: 8, marginTop: 16 }} />

        <View style={styles.rosterItem}>
          <Text style={styles.rosterLabel}>下一轮接班</Text>
          <View style={styles.personRow}>
            <View
              style={[
                styles.avatarBadgeSmall,
                { backgroundColor: nextRoster?.avatarColor || '#94A3B8' },
              ]}
            >
              <Text style={styles.avatarLetterSmall}>
                {nextRoster?.memberName.charAt(0) || '?'}
              </Text>
            </View>
            <Text style={styles.personNameSecondary}>{nextRoster?.memberName || '无'}</Text>
          </View>
        </View>
      </View>

      {/* 底部信息与动作按钮 */}
      <View style={styles.actionRow}>
        {task.status === 'CLEAN' && (
          <TouchableOpacity
            style={styles.pollButton}
            onPress={handleInitiatePoll}
            accessibilityRole="button"
            disabled={isSubmitting}
            activeOpacity={0.8}
          >
            <AlertCircle size={16} color="#475569" />
            <Text style={styles.pollButtonText}>我感觉脏脏的 (发起投票)</Text>
          </TouchableOpacity>
        )}

        {task.status === 'VOTING' && (
          <TouchableOpacity
            style={styles.viewVoteButton}
            onPress={() => onOpenPoll(task)}
            accessibilityRole="button"
            activeOpacity={0.8}
          >
            <Clock size={16} color="#B45309" />
            <Text style={styles.viewVoteButtonText}>
              查看投票进度 ({task.activePoll?.agreeCount ?? 1}/{task.activePoll?.threshold ?? 2})
            </Text>
          </TouchableOpacity>
        )}

        {task.status === 'PENDING_CLEAN' && (
          <View style={styles.pendingActionWrap}>
            {isCurrentTarget || isLeader ? (
              <TouchableOpacity
                style={styles.completeBtn}
                onPress={handleMarkCleaned}
                accessibilityRole="button"
                disabled={isSubmitting}
                activeOpacity={0.8}
              >
                <CheckCircle2 size={18} color="#FFFFFF" />
                <Text style={styles.completeBtnText}>我已打扫完毕，恢复洁净</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.waitingNotice}>
                <UserCheck size={16} color="#DC2626" />
                <Text style={styles.waitingText}>
                  正在催促 <Text style={{ fontWeight: 'bold' }}>{currentRoster?.memberName}</Text>{' '}
                  进行打扫
                </Text>
              </View>
            )}
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  cardVoting: {
    borderColor: '#FDE68A',
    backgroundColor: '#FFFDF5',
  },
  cardPending: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  titleContainer: {
    flex: 1,
    paddingRight: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  description: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 3,
  },
  statusTag: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  statusClean: {
    backgroundColor: '#DCFCE7',
  },
  statusCleanText: {
    color: '#15803D',
    fontSize: 11,
    fontWeight: '600',
  },
  statusVoting: {
    backgroundColor: '#FEF3C7',
  },
  statusVotingText: {
    color: '#B45309',
    fontSize: 11,
    fontWeight: '600',
  },
  statusPending: {
    backgroundColor: '#FEE2E2',
  },
  statusPendingText: {
    color: '#B91C1C',
    fontSize: 11,
    fontWeight: '700',
  },
  rosterSection: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  rosterItem: {
    flex: 1,
  },
  rosterLabel: {
    fontSize: 11,
    color: '#94A3B8',
    marginBottom: 6,
    fontWeight: '500',
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  avatarLetter: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  personName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E293B',
  },
  avatarBadgeSmall: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 6,
  },
  avatarLetterSmall: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: 'bold',
  },
  personNameSecondary: {
    fontSize: 13,
    fontWeight: '500',
    color: '#64748B',
  },
  selfBadge: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    marginLeft: 6,
  },
  selfBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  actionRow: {
    marginTop: 4,
  },
  pollButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  pollButtonText: {
    color: '#334155',
    fontSize: 13,
    fontWeight: '600',
  },
  viewVoteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF3C7',
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  viewVoteButtonText: {
    color: '#92400E',
    fontSize: 13,
    fontWeight: '700',
  },
  pendingActionWrap: {
    width: '100%',
  },
  completeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A',
    paddingVertical: 11,
    borderRadius: 10,
    gap: 8,
  },
  completeBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  waitingNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEE2E2',
    paddingVertical: 9,
    borderRadius: 10,
    gap: 6,
  },
  waitingText: {
    color: '#991B1B',
    fontSize: 12,
  },
});
