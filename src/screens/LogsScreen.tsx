// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 清洁履约存证与历史 (LogsScreen)
// ==============================================================================

import React from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { useDorm } from '../context/DormContext';
import { HeaderBar } from '../components/HeaderBar';
import { CheckCircle2, History, Award, Calendar } from 'lucide-react-native';

export const LogsScreen: React.FC = () => {
  const { logs, refreshData, isLoading, members } = useDorm();

  // 简易格式化时间
  const formatTime = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours().toString().padStart(2, '0')}:${d
        .getMinutes()
        .toString()
        .padStart(2, '0')}`;
    } catch {
      return isoString;
    }
  };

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
        {/* 顶部荣誉统计卡 */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryIconWrap}>
            <Award size={24} color="#D97706" />
          </View>
          <View style={styles.summaryTextWrap}>
            <Text style={styles.summaryTitle}>宿舍卫生履约档案</Text>
            <Text style={styles.summarySub}>
              累计完成打扫 {logs.length} 次 • 轮流守信，寝室常新
            </Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <History size={16} color="#64748B" />
          <Text style={styles.sectionTitle}>最近清洁打卡记录</Text>
        </View>

        {logs.length === 0 ? (
          <View style={styles.emptyBox}>
            <Calendar size={36} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>暂无历史打扫记录</Text>
            <Text style={styles.emptySub}>打扫完成后点击“确认打扫”，记录将在此存证。</Text>
          </View>
        ) : (
          logs.map((log) => {
            const member = members.find((m) => m.name === log.memberName);
            return (
              <View key={log.id} style={styles.logCard}>
                <View style={styles.logLeft}>
                  <View style={styles.checkIcon}>
                    <CheckCircle2 size={18} color="#16A34A" />
                  </View>
                </View>

                <View style={styles.logMain}>
                  <View style={styles.logHeader}>
                    <Text style={styles.logTaskTitle}>{log.taskTitle}</Text>
                    <Text style={styles.logTime}>{formatTime(log.cleanedAt)}</Text>
                  </View>

                  <View style={styles.cleanerRow}>
                    <View
                      style={[
                        styles.cleanerDot,
                        { backgroundColor: member?.avatarColor || '#3B82F6' },
                      ]}
                    />
                    <Text style={styles.cleanerName}>{log.memberName} 打扫完成</Text>
                  </View>

                  {Boolean(log.note) && <Text style={styles.logNote}>“{log.note}”</Text>}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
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
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginBottom: 16,
  },
  summaryIconWrap: {
    backgroundColor: '#FEF3C7',
    padding: 10,
    borderRadius: 12,
    marginRight: 12,
  },
  summaryTextWrap: {
    flex: 1,
  },
  summaryTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#92400E',
  },
  summarySub: {
    fontSize: 12,
    color: '#B45309',
    marginTop: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#475569',
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 4,
  },
  logCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  logLeft: {
    marginRight: 12,
    paddingTop: 2,
  },
  checkIcon: {
    backgroundColor: '#DCFCE7',
    borderRadius: 14,
    padding: 4,
  },
  logMain: {
    flex: 1,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  logTaskTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  logTime: {
    fontSize: 11,
    color: '#94A3B8',
  },
  cleanerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  cleanerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  cleanerName: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '500',
  },
  logNote: {
    fontSize: 12,
    color: '#64748B',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 6,
    fontStyle: 'italic',
  },
});
