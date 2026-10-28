// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 排班与成员管理 (ManageScreen)
// ==============================================================================

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Share,
  Platform,
} from 'react-native';
import { useDorm } from '../context/DormContext';
import { useFeedback } from '../components/FeedbackProvider';
import { HeaderBar } from '../components/HeaderBar';
import {
  Users,
  PlusCircle,
  ArrowUp,
  ArrowDown,
  Shield,
  Copy,
  Sparkles,
  Check,
  X,
} from 'lucide-react-native';

export const ManageScreen: React.FC = () => {
  const { currentDorm, currentMember, members, tasks, createTask, updateRoster } = useDorm();

  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [saving, setSaving] = useState(false);
  const { notify } = useFeedback();

  const isLeader = currentMember?.role === 'LEADER';

  const handleMoveRoster = async (taskId: string, index: number, direction: 'UP' | 'DOWN') => {
    if (saving) return;
    const task = tasks.find((item) => item.id === taskId);
    if (!task || task.status !== 'CLEAN') return;
    const list = [...task.rosters];
    const targetIndex = direction === 'UP' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= list.length) return;
    [list[index], list[targetIndex]] = [list[targetIndex], list[index]];
    setSaving(true);
    try { await updateRoster(taskId, list.map((item) => item.memberId)); }
    catch (err) { notify('调整失败', err instanceof Error ? err.message : '请重试'); }
    finally { setSaving(false); }
  };

  const handleCreateTask = async () => {
    if (saving) return;
    if (!taskTitle.trim()) { notify('提示', '请输入清洁项目名称'); return; }
    setSaving(true);
    try {
      await createTask(taskTitle.trim(), taskDesc.trim(), members.map((member) => member.id));
      setTaskTitle(''); setTaskDesc(''); setShowAddTaskModal(false);
    } catch (err) { notify('创建失败', err instanceof Error ? err.message : '请重试'); }
    finally { setSaving(false); }
  };

  const handleCopyCode = async () => {
    const code = currentDorm?.code || '';
    try {
      if (Platform.OS === 'web') {
        const clipboard = (globalThis as typeof globalThis & {
          navigator?: { clipboard?: { writeText: (text: string) => Promise<void> } };
        }).navigator?.clipboard;
        if (clipboard) {
          await clipboard.writeText(code);
          setCopiedCode(true);
          setTimeout(() => setCopiedCode(false), 2000);
        } else notify('宿舍邀请码', `${code}，请记下此码并分享给室友。`);
      } else await Share.share({ message: `加入「${currentDorm?.name}」，宿舍邀请码：${code}` });
    } catch { notify('宿舍邀请码', `${code}，请记下此码并分享给室友。`); }
  };

  return (
    <View style={styles.container}>
      <HeaderBar />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* 入舍邀请码卡片 */}
        <View style={styles.inviteCard}>
          <View style={styles.inviteLeft}>
            <Text style={styles.inviteTitle}>寝室入驻邀请码</Text>
            <Text style={styles.inviteCode}>{currentDorm?.code}</Text>
            <Text style={styles.inviteHint}>室友使用邀请码、昵称和 PIN 加入</Text>
          </View>
          <TouchableOpacity style={styles.copyBtn} accessibilityRole="button" accessibilityLabel="分享邀请码" onPress={handleCopyCode} activeOpacity={0.7}>
            {copiedCode ? <Check size={18} color="#16A34A" /> : <Copy size={18} color="#2563EB" />}
            <Text style={[styles.copyBtnText, copiedCode && { color: '#16A34A' }]}>
              {copiedCode ? '已复制' : '分享码'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 成员列表 */}
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Users size={18} color="#2563EB" />
            <Text style={styles.sectionTitle}>宿舍成员列表 ({members.length} 人)</Text>
          </View>
        </View>

        <View style={styles.membersGrid}>
          {members.map((m) => (
            <View key={m.id} style={styles.memberCard}>
              <View style={[styles.memberAvatar, { backgroundColor: m.avatarColor }]}>
                <Text style={styles.memberAvatarText}>{m.name.charAt(0)}</Text>
              </View>
              <Text style={styles.memberNameText} numberOfLines={1}>
                {m.name}
              </Text>
              {m.role === 'LEADER' ? (
                <View style={styles.leaderBadge}>
                  <Shield size={10} color="#FFFFFF" />
                  <Text style={styles.leaderBadgeText}>舍长</Text>
                </View>
              ) : (
                <View style={styles.roommateBadge}>
                  <Text style={styles.roommateBadgeText}>室友</Text>
                </View>
              )}
            </View>
          ))}
        </View>

        {/* 排班编排管理 */}
        <View style={[styles.sectionHeader, { marginTop: 24 }]}>
          <View style={styles.sectionTitleRow}>
            <Sparkles size={18} color="#2563EB" />
            <Text style={styles.sectionTitle}>项目排班轮换编排</Text>
          </View>
          {isLeader && (
            <TouchableOpacity
              style={styles.addTaskBtn}
              accessibilityRole="button"
              onPress={() => setShowAddTaskModal(true)}
              activeOpacity={0.7}
            >
              <PlusCircle size={15} color="#2563EB" />
              <Text style={styles.addTaskBtnText}>新增项目</Text>
            </TouchableOpacity>
          )}
        </View>

        {tasks.map((task) => (
          <View key={task.id} style={styles.taskRosterBox}>
            {task.status !== 'CLEAN' && <Text style={{ color: '#B45309', fontSize: 12, marginBottom: 8 }}>本轮正在进行，完成或关闭投票后可调整排班。</Text>}
            <View style={styles.taskRosterHeader}>
              <Text style={styles.taskRosterTitle}>{task.title}</Text>
              <Text style={styles.taskRosterSub}>
                当前指针: 第 {task.currentRosterIndex + 1} 位 (
                {task.rosters[task.currentRosterIndex]?.memberName})
              </Text>
            </View>

            <View style={styles.rosterQueueList}>
              {task.rosters.map((roster, idx) => {
                const isCurrent = idx === task.currentRosterIndex;
                return (
                  <View
                    key={roster.id}
                    style={[styles.rosterRow, isCurrent && styles.rosterRowCurrent]}
                  >
                    <View style={styles.rosterIndexBadge}>
                      <Text style={styles.rosterIndexText}>{idx + 1}</Text>
                    </View>

                    <View
                      style={[styles.rosterDot, { backgroundColor: roster.avatarColor || '#3B82F6' }]}
                    />

                    <Text style={styles.rosterMemberName}>{roster.memberName}</Text>

                    {isCurrent && (
                      <View style={styles.currentIndicator}>
                        <Text style={styles.currentIndicatorText}>当前当班</Text>
                      </View>
                    )}

                    {isLeader && task.status === 'CLEAN' && (
                      <View style={styles.orderControls}>
                        {idx > 0 && (
                          <TouchableOpacity
                            style={styles.orderBtn}
                            disabled={saving}
                            accessibilityRole="button"
                            accessibilityLabel={`调整${roster.memberName}的排班顺序`}
                            onPress={() => handleMoveRoster(task.id, idx, 'UP')}
                          >
                            <ArrowUp size={14} color="#64748B" />
                          </TouchableOpacity>
                        )}
                        {idx < task.rosters.length - 1 && (
                          <TouchableOpacity
                            style={styles.orderBtn}
                            disabled={saving}
                            accessibilityRole="button"
                            accessibilityLabel={`调整${roster.memberName}的排班顺序`}
                            onPress={() => handleMoveRoster(task.id, idx, 'DOWN')}
                          >
                            <ArrowDown size={14} color="#64748B" />
                          </TouchableOpacity>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>

      {/* 新建任务弹窗 */}
      <Modal visible={showAddTaskModal} transparent animationType="slide" onRequestClose={() => !saving && setShowAddTaskModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>添加清洁任务项目</Text>
              <TouchableOpacity onPress={() => setShowAddTaskModal(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>任务名称（如：扫厕所、擦阳台玻璃）</Text>
            <TextInput
              style={styles.input}
              placeholder="请输入项目名称"
              maxLength={100}
              placeholderTextColor="#94A3B8"
              value={taskTitle}
              onChangeText={setTaskTitle}
            />

            <Text style={styles.inputLabel}>打扫要求与范围说明（可选）</Text>
            <TextInput
              style={[styles.input, { height: 70 }]}
              placeholder="如：倒空垃圾桶，套好新垃圾袋"
              maxLength={500}
              placeholderTextColor="#94A3B8"
              value={taskDesc}
              onChangeText={setTaskDesc}
              multiline
            />

            <TouchableOpacity
              style={styles.submitModalBtn}
              accessibilityRole="button"
              disabled={saving}
              onPress={handleCreateTask}
              activeOpacity={0.8}
            >
              <Text style={styles.submitModalBtnText}>确认创建并加入排班</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  inviteCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
  },
  inviteLeft: {
    flex: 1,
  },
  inviteTitle: {
    fontSize: 12,
    color: '#1E40AF',
    fontWeight: '600',
  },
  inviteCode: {
    fontSize: 26,
    fontWeight: '900',
    color: '#1D4ED8',
    letterSpacing: 2,
    marginVertical: 4,
  },
  inviteHint: {
    fontSize: 11,
    color: '#64748B',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 4,
  },
  copyBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2563EB',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  addTaskBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
  },
  addTaskBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2563EB',
  },
  membersGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  memberCard: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
  },
  memberAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  memberAvatarText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 14,
  },
  memberNameText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#1E293B',
  },
  leaderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F59E0B',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
    gap: 2,
  },
  leaderBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: 'bold',
  },
  roommateBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
  },
  roommateBadgeText: {
    color: '#64748B',
    fontSize: 9,
    fontWeight: 'bold',
  },
  taskRosterBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  taskRosterHeader: {
    marginBottom: 10,
  },
  taskRosterTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  taskRosterSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  rosterQueueList: {
    gap: 6,
  },
  rosterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rosterRowCurrent: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
  },
  rosterIndexBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  rosterIndexText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
  },
  rosterDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  rosterMemberName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
    flex: 1,
  },
  currentIndicator: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginRight: 6,
  },
  currentIndicatorText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  orderControls: {
    flexDirection: 'row',
    gap: 4,
  },
  orderBtn: {
    padding: 4,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1E293B',
    marginBottom: 16,
  },
  submitModalBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  submitModalBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 14,
  },
});
