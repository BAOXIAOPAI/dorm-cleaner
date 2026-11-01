import React, { useRef, useState } from 'react';
import { AppState, Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { SafeAreaView } from 'react-native-safe-area-context';
import { APP_CONFIG } from '../config';
import { CloudBaseHttpClient } from '../api/cloudbaseHttpCore';
import { runCloudBaseVerification, VerificationNetwork, VerificationReport, VerificationStep } from '../api/cloudbaseVerification';
import { createXhrFetch } from '../api/xhrFetch';
import { Brand, Button, Text, ui } from '../ui';
import { colors, serif } from '../ui/theme';

let client: CloudBaseHttpClient | undefined;
const browser = globalThis as typeof globalThis & {
  document?: { visibilityState?: string };
  navigator?: { clipboard?: { writeText(value: string): Promise<void> } };
};
const getClient = () => client ||= new CloudBaseHttpClient({
  envId: APP_CONFIG.CLOUDBASE_ENV_ID, publishableKey: APP_CONFIG.CLOUDBASE_PUBLISHABLE_KEY,
  storage: AsyncStorage, randomUUID: Crypto.randomUUID,
  fetch: Platform.OS === 'web' ? fetch : (createXhrFetch({ timeoutMs: 15000 }) ?? fetch) as typeof fetch,
});
const networkNames: Record<VerificationNetwork, string> = { mobile: '移动流量', campus: '校园 Wi-Fi', other: '其他网络' };
export function CloudBaseVerificationScreen() {
  const [network, setNetwork] = useState<VerificationNetwork | null>(null);
  const [steps, setSteps] = useState<VerificationStep[]>([]);
  const [report, setReport] = useState<VerificationReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const start = async () => {
    if (!network || lock.current) return;
    lock.current = true; setBusy(true); setSteps([]); setReport(null); setNotice('');
    try {
      const result = await runCloudBaseVerification({ client: getClient(), storage: AsyncStorage, network,
        platform: Platform.OS, onStep: step => setSteps(previous => [...previous, step]),
        shouldContinue: () => Platform.OS === 'web' ? browser.document?.visibilityState !== 'hidden' : AppState.currentState === 'active',
      });
      setReport(result);
    } catch { setNotice('验证配置或本机存储不可用，请联系开发者。现有寝室数据仍保留。'); }
    finally { lock.current = false; setBusy(false); }
  };
  const share = async () => {
    if (!report) return;
    try {
      const text = JSON.stringify(report, null, 2);
      if (Platform.OS === 'web') {
        if (!browser.navigator?.clipboard) throw new Error('Clipboard unavailable');
        await browser.navigator.clipboard.writeText(text); setNotice('验证报告已复制。');
      } else await Share.share({ title: '苏宿云端验证报告', message: text });
    } catch { setNotice('暂时无法导出，请保留本页结果后重试。'); }
  };
  return <SafeAreaView style={styles.page}><ScrollView contentContainerStyle={styles.content}>
    <Brand />
    <Text accessibilityRole="header" style={styles.title}>新云端连接验证</Text>
    <Text style={ui.meta}>迁移第一阶段 · 独立测试环境</Text>
    <Text style={styles.copy}>请先关闭 VPN，再选择当前网络。验证会检查登录、合成 PIN、记录读取和会话续期，通常需要几秒钟。</Text>
    <Text style={ui.meta}>这是独立验证入口，使用自动生成的测试记录。当前寝室和打扫记录仍保留在原处。</Text>
    <View style={styles.section}>
      <Text style={ui.label}>当前使用的网络</Text>
      <View style={styles.networks}>{(Object.keys(networkNames) as VerificationNetwork[]).map(value =>
        <Button key={value} label={`${network === value ? '已选 · ' : ''}${networkNames[value]}`} disabled={busy}
          variant={network === value ? 'primary' : 'secondary'} onPress={() => { setNetwork(value); setReport(null); setSteps([]); setNotice(''); }} />)}</View>
    </View>
    <Button label={busy ? '正在验证…' : '开始验证'} loading={busy} disabled={!network || busy} onPress={() => { void start(); }} />
    <View accessibilityLiveRegion="polite" style={styles.results}>
      {steps.map(step => <View key={step.name} style={styles.step}><Text style={styles.stepName}>{step.name}</Text>
        <Text style={step.passed ? ui.meta : styles.failed}>{step.passed ? `通过 · ${step.durationMs} ms` : `未通过 · ${step.code}`}</Text></View>)}
      {report && <Text style={styles.copy}>{report.passed
        ? report.restoredPreviousProbe === true ? '本轮验证通过，已恢复上次的测试身份。' : '本轮验证通过。请彻底关闭并重新打开，再运行一次，检查重启恢复。'
        : '本轮验证未通过。请导出报告，再尝试其他网络。不会自动反复请求。'}</Text>}
    </View>
    {report && <Button label={Platform.OS === 'web' ? '复制验证报告' : '导出验证报告'} variant="secondary" onPress={() => { void share(); }} />}
    {Boolean(notice) && <Text accessibilityLiveRegion="polite" style={styles.copy}>{notice}</Text>}
    <Text style={styles.foot}>请分别在移动流量和校园 Wi-Fi 下验证。报告只含步骤、耗时和错误码，不含 PIN、令牌或成员资料。桌面通过仍需两部实际手机验收。</Text>
  </ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { width: '100%', maxWidth: 520, alignSelf: 'center', padding: 24, paddingBottom: 48 },
  title: { ...serif(30), marginTop: 40, marginBottom: 12 },
  copy: { fontSize: 14, lineHeight: 25, marginVertical: 16 },
  section: { marginTop: 32, marginBottom: 24 }, networks: { gap: 8 },
  results: { marginTop: 24 }, step: { borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: 16, gap: 6 },
  stepName: { fontSize: 14, lineHeight: 22 }, failed: { color: colors.danger, fontSize: 12, lineHeight: 21 },
  foot: { color: colors.muted, fontSize: 12, lineHeight: 22, marginTop: 32 },
});
