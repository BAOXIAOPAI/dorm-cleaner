import React, { useRef, useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import Constants from 'expo-constants';
import { Button, Sheet, Text, ui } from '../ui';
import { useFeedback } from './FeedbackProvider';
import { AndroidRelease, canUpgrade, DOWNLOAD_PAGE_URL, fetchAndroidRelease } from '../utils/appUpdates';
import { appRuntime } from '../utils/appRuntime';
import { APP_CONFIG } from '../config';

export function AppUpdateControl() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [release, setRelease] = useState<AndroidRelease | null>(null);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const { notify } = useFeedback();
  const version = appRuntime.appVersion;
  const installed = {
    packageName: Constants.expoConfig?.android?.package || '',
    versionCode: Number(appRuntime.buildVersion), sdk: Number(Platform.Version),
  };
  const available = Platform.OS === 'android' && release && canUpgrade(release, installed);
  const openDownload = async () => {
    try { await Linking.openURL(APP_CONFIG.CVM_TEST ? 'https://github.com/BAOXIAOPAI/susu-downloads/releases/tag/v0.3.7-cvm-test.1' : DOWNLOAD_PAGE_URL); }
    catch { notify('未能打开下载页', '请检查网络后重试'); }
  };
  const check = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setRelease(null);
    try { setRelease(await fetchAndroidRelease(installed.packageName)); }
    catch { setError('暂时无法检查更新，请检查网络后重试。'); }
    finally { lock.current = false; setBusy(false); }
  };
  return <>
    <Button label="版本与下载" variant="text" onPress={() => setVisible(true)} />
    <Sheet visible={visible} title="苏宿" onClose={() => setVisible(false)}>
      <Text style={ui.meta}>当前版本 {version}{Platform.OS === 'web' ? ' · 网页预览' : ''}</Text>
      <View style={{ gap: 12, marginTop: 22 }}>
        {Platform.OS === 'android' && !APP_CONFIG.CVM_TEST && <Button label={busy ? '正在检查…' : '检查更新'} variant="secondary" loading={busy} onPress={check} />}
        {Boolean(error) && <Text accessibilityRole="alert" style={ui.meta}>{error}</Text>}
        {release && <View style={{ gap: 8 }}>
          <Text>{release.revoked ? '下载版本暂已撤回' : available ? `新版本 ${release.versionName} 可下载` : installed.packageName !== release.packageName ? '下载页提供独立体验包，无法覆盖当前包' : release.minSdk > installed.sdk ? '新版本暂不支持当前系统' : `当前无需升级 · 下载版 ${release.versionName}`}</Text>
          {!release.revoked && release.notes.map((line, index) => <Text key={index} style={ui.meta}>{line}</Text>)}
        </View>}
        <Button label="打开下载页" onPress={openDownload} />
        <Text style={ui.meta}>{APP_CONFIG.CVM_TEST ? 'CVM 独立测试包，与“苏宿云端体验”分别安装。请保留旧 App，测试记录不会导入旧版。' : '将下载页分享给室友。安装新版时直接覆盖，保留原有记录。'}</Text>
      </View>
    </Sheet>
  </>;
}
