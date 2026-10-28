// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 根入口与导航容器 (App.tsx)
// ==============================================================================

import React, { useState, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity, Text, StatusBar, ActivityIndicator } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { FeedbackProvider } from './src/components/FeedbackProvider';
import { DormProvider, useDorm } from './src/context/DormContext';
import { HomeScreen } from './src/screens/HomeScreen';
import { ManageScreen } from './src/screens/ManageScreen';
import { LogsScreen } from './src/screens/LogsScreen';
import { JoinDormScreen } from './src/screens/JoinDormScreen';
import { requestNotificationPermission } from './src/utils/notification';
import { CheckSquare, Users, History } from 'lucide-react-native';

type TabName = 'HOME' | 'MANAGE' | 'LOGS';

const AppContent: React.FC = () => {
  const { currentDorm, currentMember, isBootstrapping, error, refreshData } = useDorm();
  const [activeTab, setActiveTab] = useState<TabName>('HOME');

  useEffect(() => {
    // 启动时申请系统通知权限
    requestNotificationPermission();
  }, [currentMember?.id]);

  useEffect(() => { setActiveTab('HOME'); }, [currentDorm?.id]);

  if (isBootstrapping) return <View style={styles.loading}>
    <ActivityIndicator size="large" color="#2563EB" />
    <Text style={styles.loadingText}>正在恢复宿舍记录…</Text>
  </View>;

  // 未登录/未加入宿舍时，展示入舍流程
  if (!currentDorm || !currentMember) {
    return <SafeAreaView style={styles.safeArea}><JoinDormScreen /></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />

      {error && <TouchableOpacity accessibilityRole="button" style={styles.errorBanner} onPress={refreshData}>
        <Text style={styles.errorText}>{error} · 点击重试</Text>
      </TouchableOpacity>}

      {/* 视图内容切换 */}
      <View style={styles.screenContainer}>
        {activeTab === 'HOME' && <HomeScreen />}
        {activeTab === 'MANAGE' && <ManageScreen />}
        {activeTab === 'LOGS' && <LogsScreen />}
      </View>

      {/* 底部导航栏 */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.tabItem}
          onPress={() => setActiveTab('HOME')}
          activeOpacity={0.7}
        >
          <CheckSquare
            size={22}
            color={activeTab === 'HOME' ? '#2563EB' : '#94A3B8'}
            strokeWidth={activeTab === 'HOME' ? 2.5 : 2}
          />
          <Text style={[styles.tabLabel, activeTab === 'HOME' && styles.tabLabelActive]}>
            清洁看板
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          accessibilityRole="button"
          style={styles.tabItem}
          onPress={() => setActiveTab('MANAGE')}
          activeOpacity={0.7}
        >
          <Users
            size={22}
            color={activeTab === 'MANAGE' ? '#2563EB' : '#94A3B8'}
            strokeWidth={activeTab === 'MANAGE' ? 2.5 : 2}
          />
          <Text style={[styles.tabLabel, activeTab === 'MANAGE' && styles.tabLabelActive]}>
            排班与成员
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          accessibilityRole="button"
          style={styles.tabItem}
          onPress={() => setActiveTab('LOGS')}
          activeOpacity={0.7}
        >
          <History
            size={22}
            color={activeTab === 'LOGS' ? '#2563EB' : '#94A3B8'}
            strokeWidth={activeTab === 'LOGS' ? 2.5 : 2}
          />
          <Text style={[styles.tabLabel, activeTab === 'LOGS' && styles.tabLabelActive]}>
            打扫历史
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <FeedbackProvider><DormProvider>
        <AppContent />
      </DormProvider></FeedbackProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
  },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8FAFC' },
  loadingText: { marginTop: 16, color: '#64748B' },
  errorBanner: { backgroundColor: '#FEF2F2', padding: 12 },
  errorText: { color: '#B91C1C', fontSize: 13 },
  screenContainer: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingVertical: 8,
    paddingBottom: 12,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: '#94A3B8',
    marginTop: 3,
  },
  tabLabelActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
});
