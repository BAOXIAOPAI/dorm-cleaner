import React, { useRef, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ArrowRight, Check, ChevronDown, Copy, LogOut, RefreshCw } from 'lucide-react-native';
import { useDorm } from '../context/DormContext';
import { useFeedback } from './FeedbackProvider';
import { Avatar, Brand, Button, Sheet, Text, ui } from '../ui';
import { colors as c, serif } from '../ui/theme';
import { AppUpdateControl } from './AppUpdateControl';
import { DiagnosticsControl } from './DiagnosticsControl';
import { NotificationCenter } from './NotificationCenter';
import { APP_CONFIG } from '../config';

export const HeaderBar: React.FC<{ navigation?: React.ReactNode; onOpenTask: (taskId: string, pollId: string) => void }> = ({ navigation, onOpenTask }) => {
  const { currentDorm, currentMember, members, isMockMode, isLoading, refreshData, switchDemoMember, logout } = useDorm();
  const { confirm, notify } = useFeedback();
  const [panel, setPanel] = useState<'room' | 'members' | 'rules' | null>(null);
  const lock = useRef(false);
  const wide = useWindowDimensions().width >= 900;
  const canSwitch = isMockMode && currentDorm?.id === 'dorm-602';
  if (!currentDorm || !currentMember) return null;
  const copy = async () => {
    try {
      const clipboard = (globalThis as typeof globalThis & { navigator?: { clipboard?: { writeText: (value: string) => Promise<void> } } }).navigator?.clipboard;
      if (Platform.OS === 'web' && clipboard) { await clipboard.writeText(currentDorm.code); notify('已复制邀请码', currentDorm.code); }
      else await Share.share({ message: `加入「${currentDorm.name}」，邀请码：${currentDorm.code}` });
    } catch { notify('寝室邀请码', `${currentDorm.code}，请记下此码并分享给室友。`); }
  };
  const exit = async () => {
    if (lock.current) return; lock.current = true;
    try { if (!await confirm('退出当前身份？', '寝室和打扫记录仍保留，下次用邀请码、昵称和 PIN 重新进入。', '退出')) return; setPanel(null); await logout(); }
    catch (error) { notify('退出失败', error instanceof Error ? error.message : '请重试'); }
    finally { lock.current = false; }
  };
  const switchTo = async (id: string) => {
    if (lock.current) return; lock.current = true;
    try { await switchDemoMember(id); setPanel(null); }
    catch (error) { notify('切换失败', error instanceof Error ? error.message : '请重试'); }
    finally { lock.current = false; }
  };
  return <>
    <View style={[s.header, wide && { paddingHorizontal: 40, minHeight: 88 }]}><Brand compact={!wide} />{navigation}<NotificationCenter onOpenTask={onOpenTask} />
      <View style={s.account}><Pressable accessibilityRole="button" accessibilityLabel="我的寝室" onPress={() => setPanel('room')} style={s.roomButton}><Text numberOfLines={1} style={s.roomName}>{currentDorm.name}</Text><ChevronDown size={13} color={c.muted} aria-hidden /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={canSwitch ? `切换室友，当前${currentMember.name}` : `当前身份${currentMember.name}`} onPress={() => setPanel(canSwitch ? 'members' : 'room')} style={s.profile}><Avatar name={currentMember.name} color={currentMember.avatarColor} size={30} />{wide && <Text numberOfLines={1} style={[ui.meta, { maxWidth: 100 }]}>{currentMember.name}</Text>}</Pressable></View>
    </View>
    <Sheet visible={panel === 'room'} title={currentDorm.name} onClose={() => setPanel(null)}>
      <Text style={ui.meta}>{members.length} 位室友 · {isMockMode ? canSwitch ? '本机演示' : '本机保存' : '云端协作'}</Text>
      <View style={s.invite}><View><Text style={ui.meta}>寝室邀请码</Text><Text selectable style={[serif(30), { marginTop: 8 }]}>{currentDorm.code}</Text></View><Button label={Platform.OS === 'web' ? '复制' : '分享'} variant="text" icon={<Copy size={16} color={c.ink} />} onPress={copy} /></View>
      <View style={s.detailRow}><Text style={ui.meta}>当前身份</Text><Text>{currentMember.name} · {currentMember.role === 'LEADER' ? '舍长' : '室友'}</Text></View>
      <Button label="我们的清洁约定" variant="text" onPress={() => setPanel('rules')} icon={<ArrowRight size={16} color={c.ink} />} />
      <Button label={isLoading ? '正在更新…' : '刷新寝室记录'} variant="text" disabled={isLoading} onPress={() => { void refreshData(); }} icon={<RefreshCw size={16} color={c.ink} />} />
      {canSwitch && <Button label="切换演示室友" variant="text" onPress={() => setPanel('members')} />}
      <AppUpdateControl />
      <DiagnosticsControl />
      <View style={ui.rule} /><Button label="退出当前身份" variant="secondary" onPress={exit} icon={<LogOut size={16} color={c.ink} />} />
    </Sheet>
    <Sheet visible={panel === 'members'} title="换个室友，体验一下" onClose={() => setPanel(null)}>
      <Text style={[ui.meta, { marginBottom: 16 }]}>仅预置 602 演示寝室可直接切换身份。</Text>
      {canSwitch && members.map(member => <Pressable key={member.id} accessibilityRole="button" accessibilityLabel={`切换为${member.name}`} disabled={isLoading} onPress={() => switchTo(member.id)} style={s.member}>
        <Avatar name={member.name} color={member.avatarColor} /><View style={{ flex: 1 }}><Text>{member.name}</Text><Text style={ui.meta}>{member.role === 'LEADER' ? '舍长 · 可管理排班' : '室友 · 投票与当班打扫'}</Text></View>{currentMember.id === member.id && <Check size={18} color={c.accent} />}
      </Pressable>)}
    </Sheet>
    <Sheet visible={panel === 'rules'} title="简单的清洁约定" onClose={() => setPanel(null)}>
      {[
        ['发现脏了，就投一票', '发起人自动赞成。发起时室友人数的一半向上取整，即本轮门槛；舍长发起或赞成可直接通过。'],
        ['一轮结束，再往后轮', (APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST) || isMockMode ? '每项任务由舍长选择参与人。舍长可随时调整排班，第一位立即当班；仅当班人或舍长可确认完成，之后按新顺序轮换。已完成记录不变。' : '投票中与待打扫时冻结当班人和轮值。仅当班人或舍长可确认完成；记录归实际当班人，之后轮到下一位。'],
        ['大家有时间考虑', '投票可改选，24 小时未通过则结束。新加入的室友从下一轮参与，未通过或过期不推进排班。'],
      ].map(([title, copy]) => <View key={title} style={{ marginVertical: 12 }}><Text style={{ fontSize: 15, marginBottom: 8 }}>{title}</Text><Text style={ui.meta}>{copy}</Text></View>)}
      <Text style={[ui.meta, { marginTop: 16 }]}>云端寝室的投票、结果和完成动态保存在消息中。系统通知需使用配置了推送通道的安卓安装包，并在消息页开启。</Text>
    </Sheet>
  </>;
};
const s = StyleSheet.create({
  header: { width: '100%', maxWidth: 1280, alignSelf: 'center', minHeight: 72, paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, zIndex: 10 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }, roomButton: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 48, paddingHorizontal: 6, flexShrink: 1 }, roomName: { fontSize: 12, maxWidth: 160 },
  profile: { minHeight: 48, minWidth: 48, paddingHorizontal: 6, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }, invite: { marginVertical: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  detailRow: { minHeight: 56, flexDirection: 'row', justifyContent: 'space-between', gap: 16, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: c.line, marginBottom: 16 },
  member: { minHeight: 72, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: c.line },
});
