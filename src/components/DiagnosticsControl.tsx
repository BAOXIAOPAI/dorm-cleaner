import React, { useRef, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { Button, Sheet, Text, ui } from '../ui';
import { useFeedback } from './FeedbackProvider';
import { DiagnosticSnapshot, bindDiagnosticRecorder, diagnosticReportText, getDiagnosticSnapshot, isDiagnosticSnapshotCurrent, uploadDiagnosticSnapshot } from '../utils/diagnostics';

export function DiagnosticsControl() {
  const [visible, setVisible] = useState(false);
  const [snapshot, setSnapshot] = useState<DiagnosticSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [readError, setReadError] = useState(false);
  const lock = useRef(false);
  const opening = useRef(0);
  const { notify } = useFeedback();
  const open = async () => {
    if (lock.current) return;
    const request = ++opening.current;
    const record = bindDiagnosticRecorder();
    setReceipt(''); setReadError(false); setSnapshot(null); setVisible(true);
    try {
      const next = await getDiagnosticSnapshot();
      if (request === opening.current && isDiagnosticSnapshotCurrent(next)) setSnapshot(next);
      else if (request === opening.current) setReadError(true);
    } catch (error) {
      void record('storage', error, { code: 'STORAGE' });
      if (request === opening.current) setReadError(true);
    }
  };
  const current = async () => {
    const next = await getDiagnosticSnapshot();
    if (!isDiagnosticSnapshotCurrent(next)) throw new Error('AUTH_REQUIRED');
    setSnapshot(next); return next;
  };
  const exportLog = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    const record = bindDiagnosticRecorder();
    try {
      const next = await current();
      const text = diagnosticReportText(next.report);
      if (!isDiagnosticSnapshotCurrent(next)) throw new Error('AUTH_REQUIRED');
      if (Platform.OS === 'web') {
        const clipboard = (globalThis as typeof globalThis & { navigator?: { clipboard?: { writeText(value: string): Promise<void> } } }).navigator?.clipboard;
        if (!clipboard) throw new Error('UNAVAILABLE');
        await clipboard.writeText(text); notify('日志已复制', '可以粘贴给开发者定位问题。');
      } else await Share.share({ title: '苏宿诊断日志', message: text });
    } catch (error) {
      void record('export', error); notify('暂时无法导出', '本机日志仍保留，请稍后重试。');
    } finally { lock.current = false; setBusy(false); }
  };
  const upload = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setReceipt('');
    const record = bindDiagnosticRecorder();
    try {
      const next = await current();
      if (!next.report.entries.length) return;
      const id = await uploadDiagnosticSnapshot(next);
      if (isDiagnosticSnapshotCurrent(next)) setReceipt(`已上传，报告编号 ${id}`);
    } catch (error) {
      void record('upload', error);
      notify('暂时无法上传', '请检查云端登录和网络后重试。本机日志仍保留。');
    } finally { lock.current = false; setBusy(false); }
  };
  return <>
    <Button label="诊断与报错日志" variant="text" disabled={busy} onPress={() => { void open(); }} />
    <Sheet visible={visible} title="诊断日志" onClose={() => { opening.current++; setVisible(false); }}>
      <View style={{ gap: 16 }}>
        <Text style={ui.meta}>{snapshot ? `最近 14 天 · ${snapshot.report.entries.length} 条记录 · 版本 ${snapshot.report.appVersion}` : readError ? '暂时无法读取日志，请关闭后重试。' : '正在读取本机日志…'}</Text>
        <Text style={ui.meta}>仅包含版本、错误码和代码位置，不含 PIN、邀请码、姓名或操作正文。上传由你主动提交，用于定位问题。</Text>
        {snapshot && !snapshot.storageAvailable && <Text style={ui.meta}>设备日志暂无法保存，这次打开期间的记录仍可导出。</Text>}
        <Button label={Platform.OS === 'web' ? '复制日志' : '导出日志'} variant="secondary" disabled={!snapshot || busy} onPress={() => { void exportLog(); }} />
        <Button label={busy ? '正在处理…' : '上传到苏宿云端'} disabled={!snapshot?.scope.startsWith('cloud:') || !snapshot?.report.entries.length || busy} loading={busy} onPress={() => { void upload(); }} />
        {snapshot && !snapshot.scope.startsWith('cloud:') && <Text style={ui.meta}>本机模式可导出日志；加入云端寝室后可上传。</Text>}
        {Boolean(receipt) && <Text selectable style={ui.meta}>{receipt}</Text>}
      </View>
    </Sheet>
  </>;
}
