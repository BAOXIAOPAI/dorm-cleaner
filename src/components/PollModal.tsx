// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 投票详情与表决弹窗 (PollModal)
// ==============================================================================

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Task, Poll } from '../types';
import { useDorm } from '../context/DormContext';
import { useFeedback } from './FeedbackProvider';
import {
  X,
  ThumbsUp,
  ThumbsDown,
  CheckCircle,
  XCircle,
  Crown,
  AlertTriangle,
} from 'lucide-react-native';

interface PollModalProps {
  visible: boolean;
  task: Task | null;
  onClose: () => void;
}

export const PollModal: React.FC<PollModalProps> = ({ visible, task, onClose }) => {
  const { currentMember, members, castVote, leaderResolvePoll } = useDorm();
  const [loading, setLoading] = useState(false);
  const { notify, confirm } = useFeedback();

  if (!task || !task.activePoll) return null;

  const poll: Poll = task.activePoll;
  const isLeader = currentMember?.role === 'LEADER';
  const eligible = !poll.eligibleMemberIds || poll.eligibleMemberIds.includes(currentMember?.id || '');

  // 当前用户的投票选择
  const myVote = poll.votes.find((v) => v.memberId === currentMember?.id);

  // 门槛计算
  const threshold = poll.threshold || Math.ceil(members.length / 2);
  const agreeProgress = Math.min(1, poll.agreeCount / threshold);

  const handleVote = async (decision: 'AGREE' | 'DISAGREE') => {
    if (loading) return;
    try {
      setLoading(true);
      await castVote(poll.id, decision);
    } catch (err) {
      notify('投票失败', err instanceof Error ? err.message : '请重试');
    } finally { setLoading(false); }
  };

  const handleLeaderResolve = async (approve: boolean) => {
    if (loading) return;
    setLoading(true);
    try {
      const accepted = await confirm(approve ? '舍长一票通过' : '舍长直接驳回',
        approve ? `确认「${task.title}」需要打扫，由 ${poll.targetMemberName} 负责？` : `确认「${task.title}」暂时无需打扫，关闭本次投票？`,
        approve ? '直接通过' : '直接驳回', !approve);
      if (accepted) {
        await leaderResolvePoll(poll.id, approve);
        onClose();
      }
    } catch (err) {
      notify('裁决失败', err instanceof Error ? err.message : '请重试');
    } finally { setLoading(false); }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* 标题栏 */}
          <View style={styles.header}>
            <View>
              <Text style={styles.sheetTitle}>清洁评议投票</Text>
              <Text style={styles.sheetSubTitle}>{task.title}</Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityRole="button" accessibilityLabel="关闭投票">
              <X size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
            {/* 投票基本信息卡 */}
            <View style={styles.infoCard}>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>发起室友：</Text>
                <Text style={styles.infoVal}>{poll.initiatorName}</Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>评议责任人：</Text>
                <Text style={[styles.infoVal, { color: '#EF4444', fontWeight: 'bold' }]}>
                  {poll.targetMemberName} (当前当班)
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>发起说明：</Text>
                <Text style={styles.infoVal}>{poll.reason}</Text>
              </View>
            </View>

            {/* 计票进度条 */}
            <View style={styles.progressContainer}>
              <View style={styles.progressLabelRow}>
                <Text style={styles.progressTitle}>
                  赞成票达标进度 ({poll.agreeCount} / {threshold} 票)
                </Text>
                <Text style={styles.progressPercent}>{Math.round(agreeProgress * 100)}%</Text>
              </View>
              <View style={styles.progressBarTrack}>
                <View style={[styles.progressBarFill, { width: `${agreeProgress * 100}%` }]} />
              </View>
              <Text style={styles.progressHint}>
                本次只需 {threshold} 人赞成或舍长同意即可通过；24 小时未通过会自动结束。
              </Text>
            </View>

            {/* 室友投票明细 */}
            <Text style={styles.sectionTitle}>全员表决明细</Text>
            <View style={styles.votesList}>
              {members.map((m) => {
                const vote = poll.votes.find((v) => v.memberId === m.id);
                return (
                  <View key={m.id} style={styles.memberVoteRow}>
                    <View style={styles.memberLeft}>
                      <View style={[styles.memberDot, { backgroundColor: m.avatarColor }]} />
                      <Text style={styles.memberName}>{m.name}</Text>
                      {m.role === 'LEADER' && <Text style={styles.leaderBadge}>舍长</Text>}
                    </View>

                    <View style={styles.voteStatus}>
                      {!vote && <Text style={styles.unvotedText}>尚未表决</Text>}
                      {vote?.decision === 'AGREE' && (
                        <View style={styles.agreeBadge}>
                          <CheckCircle size={14} color="#16A34A" />
                          <Text style={styles.agreeText}>赞成打扫</Text>
                        </View>
                      )}
                      {vote?.decision === 'DISAGREE' && (
                        <View style={styles.disagreeBadge}>
                          <XCircle size={14} color="#64748B" />
                          <Text style={styles.disagreeText}>觉得还行</Text>
                        </View>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>

            {/* 舍长专属特权通道 */}
            {isLeader && (
              <View style={styles.leaderVetoBox}>
                <View style={styles.leaderVetoTitleRow}>
                  <Crown size={16} color="#D97706" />
                  <Text style={styles.leaderVetoTitle}>舍长裁决特权</Text>
                </View>
                <Text style={styles.leaderVetoDesc}>
                  舍长可无需等待全员投票，直接判定脏污并下发打扫通知，或直接撤销本次投票。
                </Text>
                <View style={styles.leaderActionButtons}>
                  <TouchableOpacity
                    style={[styles.leaderBtn, styles.leaderApproveBtn]}
                    onPress={() => handleLeaderResolve(true)}
                    disabled={loading}
                  >
                    <Text style={styles.leaderApproveText}>一票直接通过</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.leaderBtn, styles.leaderRejectBtn]}
                    onPress={() => handleLeaderResolve(false)}
                    disabled={loading}
                  >
                    <Text style={styles.leaderRejectText}>直接驳回</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>

          {/* 底部用户投票按钮栏 */}
          {!eligible && <Text style={{ paddingHorizontal: 20, color: '#B45309' }}>你在本轮投票发起后加入，可从下一轮参与。</Text>}
          <View style={styles.footerActions}>
            <TouchableOpacity
              style={[
                styles.voteBtn,
                styles.voteAgreeBtn,
                myVote?.decision === 'AGREE' && styles.voteBtnSelected,
              ]}
              accessibilityRole="button"
              onPress={() => handleVote('AGREE')}
              disabled={loading || !eligible || myVote?.decision === 'AGREE'}
              activeOpacity={0.8}
            >
              <ThumbsUp size={18} color="#FFFFFF" />
              <Text style={styles.voteBtnText}>
                {myVote?.decision === 'AGREE' ? '已赞成 (+1)' : '确实脏了 (赞成)'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.voteBtn,
                styles.voteDisagreeBtn,
                myVote?.decision === 'DISAGREE' && styles.voteBtnSelected,
              ]}
              accessibilityRole="button"
              onPress={() => handleVote('DISAGREE')}
              disabled={loading || !eligible || myVote?.decision === 'DISAGREE'}
              activeOpacity={0.8}
            >
              <ThumbsDown size={18} color="#475569" />
              <Text style={styles.voteDisagreeText}>
                {myVote?.decision === 'DISAGREE' ? '已反对' : '觉得还行 (反对)'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
    paddingBottom: 24,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
  },
  sheetSubTitle: {
    fontSize: 13,
    color: '#2563EB',
    fontWeight: '600',
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: '#F8FAFC',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  infoCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    gap: 6,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  infoLabel: {
    fontSize: 13,
    color: '#64748B',
    width: 90,
  },
  infoVal: {
    fontSize: 13,
    color: '#1E293B',
    flex: 1,
    fontWeight: '500',
  },
  progressContainer: {
    backgroundColor: '#EFF6FF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 20,
  },
  progressLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  progressTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E40AF',
  },
  progressPercent: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2563EB',
  },
  progressBarTrack: {
    height: 10,
    backgroundColor: '#DBEAFE',
    borderRadius: 5,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#2563EB',
    borderRadius: 5,
  },
  progressHint: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 8,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 10,
  },
  votesList: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 20,
  },
  memberVoteRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  memberLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  memberDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  memberName: {
    fontSize: 14,
    fontWeight: '500',
    color: '#1E293B',
  },
  leaderBadge: {
    fontSize: 10,
    backgroundColor: '#FEF3C7',
    color: '#D97706',
    fontWeight: '700',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    marginLeft: 6,
  },
  voteStatus: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  unvotedText: {
    fontSize: 12,
    color: '#94A3B8',
  },
  agreeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  agreeText: {
    fontSize: 12,
    color: '#15803D',
    fontWeight: '600',
  },
  disagreeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  disagreeText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '500',
  },
  leaderVetoBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  leaderVetoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  leaderVetoTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#92400E',
  },
  leaderVetoDesc: {
    fontSize: 12,
    color: '#78350F',
    marginBottom: 10,
  },
  leaderActionButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  leaderBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  leaderApproveBtn: {
    backgroundColor: '#F59E0B',
  },
  leaderApproveText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  leaderRejectBtn: {
    backgroundColor: '#E2E8F0',
  },
  leaderRejectText: {
    color: '#475569',
    fontWeight: '600',
    fontSize: 13,
  },
  footerActions: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 12,
    gap: 12,
  },
  voteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 12,
    gap: 8,
  },
  voteAgreeBtn: {
    backgroundColor: '#2563EB',
  },
  voteBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  voteDisagreeBtn: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  voteDisagreeText: {
    color: '#334155',
    fontWeight: '600',
    fontSize: 14,
  },
  voteBtnSelected: {
    borderWidth: 2,
    borderColor: '#0F172A',
  },
});
