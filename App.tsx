import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StatusBar, StyleSheet, Text as NativeText, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { CheckSquare, Users, History } from 'lucide-react-native';
import { FeedbackProvider } from './src/components/FeedbackProvider';
import { HeaderBar } from './src/components/HeaderBar';
import { DormProvider, useDorm } from './src/context/DormContext';
import { HomeScreen } from './src/screens/HomeScreen';
import { ManageScreen } from './src/screens/ManageScreen';
import { LogsScreen } from './src/screens/LogsScreen';
import { JoinDormScreen } from './src/screens/JoinDormScreen';
import { requestNotificationPermission } from './src/utils/notification';
import { Text } from './src/ui';
import { colors as c } from './src/ui/theme';

type Tab = 'HOME' | 'MANAGE' | 'LOGS';
const destinations = [
  { id: 'HOME' as Tab, label: '清洁', Icon: CheckSquare },
  { id: 'MANAGE' as Tab, label: '排班', Icon: Users },
  { id: 'LOGS' as Tab, label: '记录', Icon: History },
];
const AppContent = () => {
  const { currentDorm, currentMember, isBootstrapping, error, refreshData } = useDorm();
  const [tab, setTab] = useState<Tab>('HOME');
  const [manageCreate, setManageCreate] = useState(false);
  const openTab = (next: Tab) => { setManageCreate(false); setTab(next); };
  const wide = useWindowDimensions().width >= 900;
  useEffect(() => { if (currentMember) void requestNotificationPermission(); }, [currentMember?.id]);
  useEffect(() => setTab('HOME'), [currentDorm?.id]);
  if (isBootstrapping) return <View style={s.loading}><ActivityIndicator color={c.accent} /><Text style={s.loadingText}>正在恢复寝室记录…</Text></View>;
  if (!currentDorm || !currentMember) return <SafeAreaView style={s.safe}><JoinDormScreen /></SafeAreaView>;
  return <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
    <HeaderBar navigation={wide ? <View style={s.topNav}>{destinations.map(item => <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: tab === item.id }} onPress={() => openTab(item.id)} style={[s.topTab, tab === item.id && s.topActive]}><Text style={{ color: tab === item.id ? c.ink : c.muted, fontSize: 14 }}>{item.label}</Text></Pressable>)}</View> : undefined} />
    {Boolean(error) && <Pressable accessibilityRole="button" onPress={refreshData} style={s.error}><Text style={s.errorText}>{error} · 点击重试</Text></Pressable>}
    <View style={{ flex: 1, minHeight: 0 }}>
      {tab === 'HOME' && <HomeScreen onOpenManage={(create = false) => { setManageCreate(create); setTab('MANAGE'); }} />}
      {tab === 'MANAGE' && <ManageScreen initialCreate={manageCreate} />}
      {tab === 'LOGS' && <LogsScreen />}
    </View>
    {!wide && <View style={s.tabs} accessibilityRole="tablist">{destinations.map(({ id, label, Icon }) => <Pressable key={id} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: tab === id }} onPress={() => openTab(id)} style={({ pressed }) => [s.tab, pressed && { backgroundColor: c.tonal }]}>
      <Icon size={20} color={tab === id ? c.ink : c.muted} strokeWidth={tab === id ? 2 : 1.6} aria-hidden /><Text style={{ color: tab === id ? c.ink : c.muted, fontSize: 11, marginTop: 4 }}>{label}</Text>
    </Pressable>)}</View>}
  </SafeAreaView>;
};
const FontGate: React.FC<{ retry: () => void }> = ({ retry }) => {
  const [ready, error] = useFonts({
    HezhuSerif: require('./assets/fonts/HezhuSerif.ttf'),
    HezhuSerifMedium: require('./assets/fonts/HezhuSerifMedium.ttf'),
    InstrumentSans: require('./assets/fonts/InstrumentSans.ttf'),
  });
  if (!ready) return <View style={s.loading}><ActivityIndicator color={c.accent} /><NativeText style={s.loadingText}>{error ? '字体未能加载，寝室数据仍保留。' : '正在准备合住…'}</NativeText>{Boolean(error) && <Pressable accessibilityRole="button" onPress={retry} style={s.retry}><NativeText>重新加载</NativeText></Pressable>}</View>;
  return <FeedbackProvider><DormProvider><AppContent /></DormProvider></FeedbackProvider>;
};
export default function App() {
  const [attempt, setAttempt] = useState(0);
  return <SafeAreaProvider><StatusBar barStyle="dark-content" backgroundColor={c.paper} /><FontGate key={attempt} retry={() => setAttempt(value => value + 1)} /></SafeAreaProvider>;
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.paper }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.paper, padding: 24 },
  loadingText: { color: c.muted, fontSize: 14, marginTop: 16, lineHeight: 23 }, retry: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 20, marginTop: 20, backgroundColor: c.tonal, borderRadius: 8 },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.paper, paddingTop: 6, paddingBottom: 6, paddingHorizontal: 20 },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  topNav: { flexDirection: 'row', gap: 28 }, topTab: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: 'transparent' }, topActive: { borderBottomColor: c.ink },
  error: { minHeight: 48, backgroundColor: c.dangerSoft, paddingHorizontal: 22, paddingVertical: 12 }, errorText: { color: c.danger, fontSize: 12, lineHeight: 21 },
});
