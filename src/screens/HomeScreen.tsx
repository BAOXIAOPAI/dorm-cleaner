// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 首页仪表盘 (HomeScreen)
// ==============================================================================

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useDorm } from '../context/DormContext';
import { HeaderBar } from '../components/HeaderBar';
import { TaskCard } from '../components/TaskCard';
import { PollModal } from '../components/PollModal';
import { Task } from '../types';
import { AlertTriangle, BellRing, Sparkles } from 'lucide-react-native';

export const HomeScreen: React.FC = () => {
  const { tasks, currentMember, refreshData, isLoading } = useDorm();
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const selectedTaskForPoll = tasks.find((task) => task.id === selectedTaskId) || null;
  useEffect(() => {
    if (selectedTaskId && selectedTaskForPoll?.status !== 'VOTING') setSelectedTaskId(null);
  }, [selectedTaskId, selectedTaskForPoll?.status]);

  // 寻找所有已判定的待打扫任务中，轮到当前用户的任务
  const myPendingTasks = tasks.filter((t) => {
    if (t.status !== 'PENDING_CLEAN') return false;
    const currentRoster = t.rosters[t.currentRosterIndex] || t.rosters[0];
    return currentRoster && currentMember?.id === currentRoster.memberId;
  });

  return (
    <View style={styles.container}>
      <HeaderBar />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={isLoading} onRefresh={refreshData} colors={['#2563EB']} />
        }
      >
        {/* 当有强提醒轮到自己时，置顶显示警报横幅 */}
        {myPendingTasks.length > 0 && (
          <View style={styles.emergencyBanner}>
            <View style={styles.emergencyIconWrap}>
              <BellRing size={20} color="#FFFFFF" />
            </View>
            <View style={styles.emergencyTextWrap}>
              <Text style={styles.emergencyTitle}>🚨 宿舍清洁令！轮到你了！</Text>
              <Text style={styles.emergencySubtitle}>
                有 {myPendingTasks.length} 项清洁任务经室友投票已判定脏污，请尽快完成打扫：
                {myPendingTasks.map((t) => `【${t.title}】`).join(' ')}
              </Text>
            </View>
          </View>
        )}

        {/* 区域标题与快速说明 */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>公共卫生项与当班轮转</Text>
          <Text style={styles.sectionSub}>按需轮替 • 脏了即投 • 半数生效</Text>
        </View>

        {/* 任务卡片列表 */}
        {tasks.length === 0 ? (
          <View style={styles.emptyState}>
            <Sparkles size={40} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>暂无清洁任务</Text>
            <Text style={styles.emptySub}>舍长可在“排班管理”标签页中添加清洁项目。</Text>
          </View>
        ) : (
          tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onOpenPoll={(t) => setSelectedTaskId(t.id)}
            />
          ))
        )}
      </ScrollView>

      {/* 投票进展弹窗 */}
      <PollModal
        visible={Boolean(selectedTaskForPoll)}
        task={selectedTaskForPoll}
        onClose={() => setSelectedTaskId(null)}
      />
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
  emergencyBanner: {
    flexDirection: 'row',
    backgroundColor: '#DC2626',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    alignItems: 'center',
    shadowColor: '#DC2626',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  emergencyIconWrap: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    padding: 8,
    borderRadius: 10,
    marginRight: 12,
  },
  emergencyTextWrap: {
    flex: 1,
  },
  emergencyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 2,
  },
  emergencySubtitle: {
    fontSize: 12,
    color: '#FEE2E2',
    lineHeight: 16,
  },
  sectionHeader: {
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  sectionSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#334155',
    marginTop: 12,
  },
  emptySub: {
    fontSize: 13,
    color: '#94A3B8',
    marginTop: 4,
  },
});
