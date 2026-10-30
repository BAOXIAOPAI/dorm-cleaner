import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Bell, X } from 'lucide-react-native';
import { useDorm } from '../context/DormContext';
import { useNotifications } from '../context/NotificationContext';
import { MemberMessage } from '../utils/messageCore';
import { bindDiagnosticRecorder } from '../utils/diagnostics';
import { enableRemotePush, getRemotePushStatus, PushStatus, startRemotePushSession, stopRemotePushSession, subscribePushEvents, subscribePushStatus } from '../utils/pushRuntime';
import { Button, Sheet, Text, ui } from '../ui';
import { colors as c } from '../ui/theme';
import { useFeedback } from './FeedbackProvider';

const statusText: Record<PushStatus, string> = {
  unconfigured: '此安装包尚未配置系统推送', unsupported: '系统推送需使用安卓安装包',
  consent_required: '系统通知未开启', permission_denied: '请在系统设置中允许通知',
  registering: '正在连接推送服务…', ready: '设备已登记，送达仍取决于厂商通道和系统设置',
  error: '推送连接失败，可重新开启', stopped: '系统通知已关闭',
};
type Props = { onOpenTask: (taskId: string, pollId: string) => void };
export function NotificationCenter({ onOpenTask }: Props) {
  const { currentDorm, currentMember, isMockMode, refreshData } = useDorm();
  const { items, unread, loading, error, banner, refresh, markRead, resolve, dismissBanner } = useNotifications();
  const [visible, setVisible] = useState(false), [busy, setBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState(getRemotePushStatus);
  const lock = useRef(false), identity = useRef('');
  const { confirm, notify } = useFeedback();
  identity.current = `${currentDorm?.id}:${currentMember?.id}`;
  useEffect(() => subscribePushStatus(setPushStatus), []);
  useEffect(() => {
    if (isMockMode || !currentDorm || !currentMember) return;
    const member = { dormId: currentDorm.id, memberId: currentMember.id };
    const record = bindDiagnosticRecorder();
    const start = () => { void startRemotePushSession(member).catch(e => { void record('notification', e); }); };
    start();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') start(); });
    return () => listener.remove();
  }, [currentDorm?.id, currentMember?.id, isMockMode]);
  const openMessage = async (message: MemberMessage) => {
    if (lock.current) return;
    const before = identity.current, record = bindDiagnosticRecorder();
    lock.current = true;
    try {
      await markRead(message);
      if (before !== identity.current) return;
      dismissBanner(); setVisible(false);
      onOpenTask(message.taskId, message.pollId);
      void refreshData();
    } catch (e) { void record('notification', e); notify('暂时无法打开消息', '请检查网络后重试。'); }
    finally { lock.current = false; }
  };
  useEffect(() => {
    if (isMockMode) return;
    // Treat push extras as a pointer only; the authenticated server record decides access/content.
    return subscribePushEvents(event => {
      const record = bindDiagnosticRecorder(), before = identity.current;
      void (async () => {
        if (event.type !== 'opened') { await refresh(); return; }
        const message = await resolve(event.notificationId);
        if (before !== identity.current) return;
        if (message) await openMessage(message);
        else { setVisible(true); void refresh(); }
      })().catch(e => { void record('notification', e); });
    });
  }, [isMockMode, resolve, refresh, markRead, onOpenTask]);
  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(dismissBanner, 8000);
    return () => clearTimeout(timer);
  }, [banner?.id]);
  const enable = async () => {
    if (busy || !currentDorm || !currentMember) return;
    if (!await confirm('开启系统通知', '苏宿使用极光及手机厂商推送处理设备、网络信息和推送标识，用于接收投票、当班与完成提醒。你可随时在这里关闭。', '同意并开启')) return;
    const before = identity.current, record = bindDiagnosticRecorder();
    setBusy(true);
    try {
      if (before !== identity.current) return;
      await enableRemotePush({ dormId: currentDorm.id, memberId: currentMember.id });
    } catch (e) { void record('notification', e); notify('开启失败', '请稍后重试。'); }
    finally { setBusy(false); }
  };
  const disable = async () => {
    if (busy) return;
    const record = bindDiagnosticRecorder(); setBusy(true);
    try { await stopRemotePushSession(true); }
    catch (e) { void record('notification', e); notify('设备端通知已关闭', '云端设备登记暂未同步，请联网后再次关闭。'); }
    finally { setBusy(false); }
  };
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel={`消息${unread ? `，${unread}条未读` : ''}`} onPress={() => { setVisible(true); void refresh(); }} style={s.bell}>
      <Bell size={20} color={c.ink} />{unread > 0 && <View style={s.badge}><Text style={s.badgeText}>{unread > 99 ? '99+' : unread}</Text></View>}
    </Pressable>
    <Sheet visible={visible} title="寝室消息" onClose={() => setVisible(false)}>
      {!isMockMode && <View style={s.push}>
        <Text style={ui.meta}>{statusText[pushStatus]}</Text>
        {Platform.OS === 'android' && !['unconfigured', 'unsupported'].includes(pushStatus) && <View style={s.actions}>
          {pushStatus === 'permission_denied' && <Button label="系统设置" variant="text" onPress={() => { void Linking.openSettings(); }} />}
          {!['ready','registering'].includes(pushStatus) && <Button label="开启系统通知" disabled={busy} variant="text" onPress={() => { void enable(); }} />}
          {pushStatus !== 'consent_required' && <Button label={pushStatus === 'stopped' ? '重试关闭同步' : '关闭系统通知'} disabled={busy} variant="text" onPress={() => { void disable(); }} />}
        </View>}
      </View>}
      {error && <Button label="消息加载失败，点击重试" variant="secondary" onPress={() => { void refresh(); }} />}
      {!items.length && <Text style={[ui.meta, { paddingVertical: 28 }]}>{loading ? '正在读取…' : isMockMode ? '加入云端寝室后，投票和打扫消息会保存在这里。' : '暂无消息。新的投票、结果和打扫动态会出现在这里。'}</Text>}
      {items.map(message => <Pressable key={message.id} accessibilityRole="button" accessibilityLabel={`${message.readAt ? '' : '未读，'}${message.title}，${message.body}`} onPress={() => { void openMessage(message); }} style={s.message}>
        <View style={s.messageHead}><Text style={{ flex: 1, fontSize: 15 }}>{message.title}</Text>{!message.readAt && <View style={s.dot} />}</View>
        <Text style={ui.meta}>{message.body}</Text><Text style={s.time}>{new Date(message.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</Text>
      </Pressable>)}
      {items.length === 50 && <Text style={[ui.meta, { marginTop: 12 }]}>显示最近 50 条消息</Text>}
    </Sheet>
    {banner && !visible && <View style={s.banner} accessibilityLiveRegion="polite">
      <Pressable accessibilityRole="button" onPress={() => { void openMessage(banner); }} style={{ flex: 1, padding: 16 }}><Text style={{ fontSize: 15, marginBottom: 4 }}>{banner.title}</Text><Text numberOfLines={2} style={ui.meta}>{banner.body}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="收起提醒" onPress={dismissBanner} style={s.bell}><X size={18} color={c.muted} /></Pressable>
    </View>}
  </>;
}
const s = StyleSheet.create({
  bell: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: 0, top: 1, minWidth: 18, paddingHorizontal: 4, borderRadius: 10, backgroundColor: c.accent, alignItems: 'center' },
  badgeText: { color: '#fff', fontSize: 10, lineHeight: 18 },
  push: { paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: c.line }, actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  message: { borderBottomWidth: 1, borderBottomColor: c.line, paddingVertical: 18, gap: 6 }, messageHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent }, time: { color: c.muted, fontSize: 11, marginTop: 4 },
  banner: { position: 'absolute', top: 76, left: 16, right: 16, maxWidth: 580, alignSelf: 'center', backgroundColor: c.surface, borderWidth: 1, borderColor: c.control, borderRadius: 12, flexDirection: 'row', alignItems: 'center', zIndex: 50, elevation: 6 },
});
