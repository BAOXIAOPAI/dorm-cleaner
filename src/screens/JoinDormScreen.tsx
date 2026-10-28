// ==============================================================================
// 宿舍清洁管理系统 (DormCleaner) - 登录/入舍页面 (JoinDormScreen)
// ==============================================================================

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useDorm } from '../context/DormContext';
import { Sparkles, Home, Shield, LogIn } from 'lucide-react-native';

export const JoinDormScreen: React.FC = () => {
  const { joinOrCreateDorm, isLoading } = useDorm();

  const [mode, setMode] = useState<'JOIN' | 'CREATE'>('JOIN');

  // 加入寝室表单
  const [joinCode, setJoinCode] = useState('60201');
  const [memberName, setMemberName] = useState('');
  const [pinCode, setPinCode] = useState('1234');

  // 创建寝室表单
  const [dormName, setDormName] = useState('602 卫生模范寝');
  const [leaderName, setLeaderName] = useState('');
  const [leaderPin, setLeaderPin] = useState('1234');

  const handleAction = async () => {
    try {
      if (mode === 'JOIN') {
        if (!joinCode.trim()) {
          Alert.alert('提示', '请输入宿舍邀请码');
          return;
        }
        if (!memberName.trim()) {
          Alert.alert('提示', '请输入您的昵称（如：小李）');
          return;
        }
        await joinOrCreateDorm({
          dormCode: joinCode.trim(),
          memberName: memberName.trim(),
          pinCode: pinCode.trim() || '1234',
          isCreating: false,
        });
      } else {
        if (!dormName.trim()) {
          Alert.alert('提示', '请输入宿舍名称');
          return;
        }
        if (!leaderName.trim()) {
          Alert.alert('提示', '请输入舍长您的昵称');
          return;
        }
        await joinOrCreateDorm({
          dormName: dormName.trim(),
          dormCode: '', // 自动生成
          memberName: leaderName.trim(),
          pinCode: leaderPin.trim() || '1234',
          isCreating: true,
        });
      }
    } catch (err: any) {
      Alert.alert('操作失败', err.message || '未知错误');
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* 顶部品牌 */}
        <View style={styles.brandBox}>
          <View style={styles.logoCircle}>
            <Sparkles size={36} color="#FFFFFF" />
          </View>
          <Text style={styles.appTitle}>宿舍清洁卫士</Text>
          <Text style={styles.appSlogan}>按需轮替 • 脏了即投 • 拒绝推脱</Text>
        </View>

        {/* 模式切换选项卡 */}
        <View style={styles.tabContainer}>
          <TouchableOpacity
            style={[styles.tabBtn, mode === 'JOIN' && styles.tabBtnActive]}
            onPress={() => setMode('JOIN')}
          >
            <LogIn size={16} color={mode === 'JOIN' ? '#2563EB' : '#64748B'} />
            <Text style={[styles.tabText, mode === 'JOIN' && styles.tabTextActive]}>
              加入已有寝室
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabBtn, mode === 'CREATE' && styles.tabBtnActive]}
            onPress={() => setMode('CREATE')}
          >
            <Home size={16} color={mode === 'CREATE' ? '#2563EB' : '#64748B'} />
            <Text style={[styles.tabText, mode === 'CREATE' && styles.tabTextActive]}>
              创建新宿舍 (我是舍长)
            </Text>
          </TouchableOpacity>
        </View>

        {/* 表单区域 */}
        <View style={styles.card}>
          {mode === 'JOIN' ? (
            <>
              <Text style={styles.fieldLabel}>宿舍邀请码</Text>
              <TextInput
                style={styles.input}
                placeholder="例如：60201"
                placeholderTextColor="#94A3B8"
                value={joinCode}
                onChangeText={setJoinCode}
                autoCapitalize="characters"
              />

              <Text style={styles.fieldLabel}>你的寝室昵称</Text>
              <TextInput
                style={styles.input}
                placeholder="例如：阿强、小李"
                placeholderTextColor="#94A3B8"
                value={memberName}
                onChangeText={setMemberName}
              />

              <Text style={styles.fieldLabel}>个人简易PIN密码 (4位数字)</Text>
              <TextInput
                style={styles.input}
                placeholder="默认: 1234"
                placeholderTextColor="#94A3B8"
                value={pinCode}
                onChangeText={setPinCode}
                secureTextEntry
                keyboardType="numeric"
              />
            </>
          ) : (
            <>
              <Text style={styles.fieldLabel}>宿舍名称</Text>
              <TextInput
                style={styles.input}
                placeholder="例如：602 神仙居"
                placeholderTextColor="#94A3B8"
                value={dormName}
                onChangeText={setDormName}
              />

              <Text style={styles.fieldLabel}>舍长您的昵称</Text>
              <TextInput
                style={styles.input}
                placeholder="例如：老王 (舍长)"
                placeholderTextColor="#94A3B8"
                value={leaderName}
                onChangeText={setLeaderName}
              />

              <Text style={styles.fieldLabel}>舍长管理PIN密码 (4位数字)</Text>
              <TextInput
                style={styles.input}
                placeholder="默认: 1234"
                placeholderTextColor="#94A3B8"
                value={leaderPin}
                onChangeText={setLeaderPin}
                secureTextEntry
                keyboardType="numeric"
              />
            </>
          )}

          <TouchableOpacity
            style={styles.submitBtn}
            onPress={handleAction}
            disabled={isLoading}
            activeOpacity={0.8}
          >
            <Text style={styles.submitBtnText}>
              {isLoading ? '加载中...' : mode === 'JOIN' ? '立即进入宿舍' : '创建并初始化排班'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 免手机号安全提示 */}
        <View style={styles.privacyHintBox}>
          <Shield size={16} color="#16A34A" />
          <Text style={styles.privacyHintText}>
            完全免手机号注册 • 保护学生隐私 • 邀请码即开即用
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    padding: 20,
    paddingTop: 60,
  },
  brandBox: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 8,
  },
  appTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: '#0F172A',
  },
  appSlogan: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 4,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  tabTextActive: {
    color: '#2563EB',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: '#1E293B',
    marginBottom: 16,
  },
  submitBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 6,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: 'bold',
  },
  privacyHintBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    gap: 6,
  },
  privacyHintText: {
    fontSize: 12,
    color: '#15803D',
    fontWeight: '500',
  },
});
