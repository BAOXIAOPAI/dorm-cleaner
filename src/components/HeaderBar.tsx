// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 顶部信息栏组件
// ==============================================================================

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { useFeedback } from './FeedbackProvider';
import { useDorm } from '../context/DormContext';
import { Home, LogOut, RefreshCw, Shield, ChevronDown } from 'lucide-react-native';

export const HeaderBar: React.FC = () => {
  const { currentDorm, currentMember, members, isMockMode, isLoading, refreshData, switchDemoMember, logout } = useDorm();
  const [showSwitchModal, setShowSwitchModal] = useState(false);
  const { notify, confirm } = useFeedback();
  const canSwitch = isMockMode && currentDorm?.id === 'dorm-602';
  const handleLogout = async () => {
    if (!await confirm('退出当前身份', '宿舍和打扫记录会保留，下次可用邀请码、昵称和 PIN 重新进入。', '退出')) return;
    try { await logout(); } catch (err) { notify('退出失败', err instanceof Error ? err.message : '请重试'); }
  };

  if (!currentDorm || !currentMember) return null;

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.dormInfo}>
          <View style={styles.dormTitleRow}>
            <Home size={18} color="#2563EB" />
            <Text style={styles.dormName}>{currentDorm.name}</Text>
          </View>
          <Text style={styles.dormCode}>
            邀请码: <Text style={styles.dormCodeHighlight}>{currentDorm.code}</Text>
          </Text>
        </View>

        <View style={styles.rightActions}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="刷新宿舍" style={styles.iconBtn} onPress={refreshData} disabled={isLoading} activeOpacity={0.7}>
            <RefreshCw size={16} color="#64748B" />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="退出当前身份" style={styles.iconBtn} onPress={handleLogout}>
            <LogOut size={16} color="#64748B" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.bottomRow}>
        {/* 当前登录身份卡片 */}
        <TouchableOpacity
          style={styles.userBadge}
          accessibilityRole="button"
          accessibilityLabel={canSwitch ? `切换室友，当前${currentMember.name}` : `当前身份${currentMember.name}`}
          onPress={() => canSwitch && setShowSwitchModal(true)}
          disabled={isLoading || !canSwitch}
          activeOpacity={canSwitch ? 0.7 : 1}
        >
          <View style={[styles.avatarDot, { backgroundColor: currentMember.avatarColor }]} />
          <Text style={styles.userName}>{currentMember.name}</Text>
          {currentMember.role === 'LEADER' && (
            <View style={styles.leaderTag}>
              <Shield size={10} color="#FFFFFF" />
              <Text style={styles.leaderTagText}>舍长</Text>
            </View>
          )}
          {canSwitch && <ChevronDown size={14} color="#64748B" style={{ marginLeft: 4 }} />}
        </TouchableOpacity>

        {/* 模式标签 */}
        <View style={[styles.modeBadge, isMockMode ? styles.mockBadge : styles.cloudBadge]}>
          <Text style={[styles.modeText, isMockMode ? styles.mockText : styles.cloudText]}>
            {isMockMode ? (canSwitch ? '本机演示 · 可切换室友' : '本机保存') : '云端协作'}
          </Text>
        </View>
      </View>

      {/* 离线演示模式下的便捷切换室友弹窗 */}
      <Modal visible={showSwitchModal} transparent animationType="fade" onRequestClose={() => setShowSwitchModal(false)}>
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowSwitchModal(false)}
        >
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>切换当前操作室友 (单机模拟)</Text>
            <Text style={styles.modalSub}>
              演示模式下可任意切换室友身份，体验发起投票、表决与打扫闭环。
            </Text>
            {members.map((m) => (
              <TouchableOpacity
                key={m.id}
                style={[
                  styles.memberSelectRow,
                  m.id === currentMember.id && styles.memberSelectActive,
                ]}
                accessibilityRole="button"
                accessibilityLabel={`切换为${m.name}`}
                onPress={async () => {
                  setShowSwitchModal(false);
                  try { await switchDemoMember(m.id); }
                  catch (err) { notify('切换失败', err instanceof Error ? err.message : '请重试'); }
                }}
              >
                <View style={[styles.avatarCircle, { backgroundColor: m.avatarColor }]}>
                  <Text style={styles.avatarInitial}>{m.name.charAt(0)}</Text>
                </View>
                <Text style={styles.selectMemberName}>{m.name}</Text>
                {m.role === 'LEADER' && <Text style={styles.leaderHint}>[舍长]</Text>}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dormInfo: {
    flex: 1,
  },
  dormTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dormName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
  },
  dormCode: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  dormCodeHighlight: {
    fontWeight: '600',
    color: '#2563EB',
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
  },
  userBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  avatarDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  userName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  leaderTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F59E0B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    marginLeft: 6,
    gap: 2,
  },
  leaderTagText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  modeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  mockBadge: {
    backgroundColor: '#FEF3C7',
  },
  cloudBadge: {
    backgroundColor: '#DCFCE7',
  },
  modeText: {
    fontSize: 11,
    fontWeight: '500',
  },
  mockText: {
    color: '#D97706',
  },
  cloudText: {
    color: '#16A34A',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  modalSub: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 16,
  },
  memberSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 8,
    backgroundColor: '#F8FAFC',
  },
  memberSelectActive: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#3B82F6',
  },
  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  avatarInitial: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  selectMemberName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
    flex: 1,
  },
  leaderHint: {
    fontSize: 12,
    color: '#F59E0B',
    fontWeight: 'bold',
  },
});
