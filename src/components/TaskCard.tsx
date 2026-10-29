import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { ArrowRight, Check, ChevronRight } from 'lucide-react-native';
import { Task } from '../types';
import { useDorm } from '../context/DormContext';
import { useFeedback } from './FeedbackProvider';
import { Avatar, Button, Sheet, Text, ui } from '../ui';
import { colors as c, serif } from '../ui/theme';

export const taskPerson = (task: Task) => task.rosters[task.currentRosterIndex] || task.rosters[0];
export const TaskCard: React.FC<{ task: Task; onOpenPoll: (task: Task) => void; featured?: boolean }> = ({ task, onOpenPoll, featured = false }) => {
  const { currentMember, startDirtyPoll, completeCleaning } = useDorm();
  const { confirm } = useFeedback();
  const [mode, setMode] = useState<'START' | 'COMPLETE' | 'DETAIL' | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const current = taskPerson(task), next = task.rosters[(task.currentRosterIndex + 1) % Math.max(1, task.rosters.length)];
  const mine = current?.memberId === currentMember?.id;
  const leader = currentMember?.role === 'LEADER';
  const canComplete = mine || leader;
  const poll = task.activePoll;
  const myVote = poll?.votes.find(vote => vote.memberId === currentMember?.id);
  const state = { CLEAN: ['目前整洁', c.positive], VOTING: ['投票中', c.warning], PENDING_CLEAN: ['待打扫', c.accent] }[task.status];
  useEffect(() => {
    if ((mode === 'START' && task.status !== 'CLEAN') || (mode === 'COMPLETE' && task.status !== 'PENDING_CLEAN')) {
      setMode(null); setNote(''); setError('');
    }
  }, [task.status, mode]);
  const open = (view: 'START' | 'COMPLETE' | 'DETAIL') => { setMode(view); setNote(''); setError(''); };
  const close = async () => {
    if (lock.current) return;
    if (note.trim() && !await confirm('还没保存，要离开吗？', '这次填写的说明会被放弃。', '放弃修改')) return;
    setMode(null); setNote(''); setError('');
  };
  const action = () => task.status === 'VOTING' ? onOpenPoll(task) : open(task.status === 'CLEAN' ? 'START' : 'COMPLETE');
  const submit = async () => {
    if (lock.current) return; lock.current = true; setBusy(true); setError('');
    try {
      if (mode === 'START') await startDirtyPoll(task.id, note.trim() || undefined);
      else if (mode === 'COMPLETE') await completeCleaning(task.id, note.trim() || undefined);
      setMode(null); setNote('');
    } catch (err) { setError(err instanceof Error ? err.message : '操作失败，请重试；文字已保留。'); }
    finally { lock.current = false; setBusy(false); }
  };
  const last = task.lastCleanedAt ? `${new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(new Date(task.lastCleanedAt))} · ${task.lastCleanedByName || '室友'} 已打扫` : '完成第一轮后，这里会留下记录';
  const buttonLabel = task.status === 'CLEAN' ? '发起投票' : task.status === 'VOTING' ? myVote ? '查看投票' : featured ? '去投一票' : '参与投票' : canComplete ? featured && mine ? '我打扫好了' : leader && !mine ? '代确认完成' : '确认完成' : '查看进展';
  const Queue = () => <View style={s.queue}><View style={s.person}><Text style={s.small}>当班</Text><Avatar name={current?.memberName || '—'} color={current?.avatarColor} size={27} /><Text style={s.personName}>{current?.memberName || '暂未排班'}</Text></View><ArrowRight size={14} color={c.muted} accessible={false} /><View style={s.person}><Text style={s.small}>下一位</Text><Avatar name={next?.memberName || '—'} color={next?.avatarColor} size={27} /><Text style={s.personName}>{next?.memberName || '暂未排班'}</Text></View></View>;
  return <>
    <View style={featured ? s.feature : s.card}>
      {featured ? <>
        <View style={s.heading}><Text style={s.small}>{task.status === 'VOTING' ? myVote ? '等待室友的意见' : '听听你的意见' : mine ? '待你完成' : '本轮清洁'}</Text><Text style={s.small}>{task.status === 'VOTING' ? `还需 ${Math.max(0, (poll?.threshold || 1) - (poll?.agreeCount || 0))} 票通过` : '一起照顾这间寝室'}</Text></View>
        <Text style={serif(27)} accessibilityRole="header">{task.title}{task.status === 'VOTING' ? '，需要打扫吗？' : mine ? '，轮到你了' : `，${current?.memberName || '室友'}当班`}</Text>
        <Text style={[s.description, { marginTop: 10 }]}>{task.status === 'VOTING' ? `${poll?.initiatorName || '室友'} 邀请你一起确认。半数赞成或舍长同意后生效。` : mine ? '室友已确认需要打扫，收拾好后记一下。' : '完成后会自动交给下一位，公平轮着来。'}</Text>
        <View style={s.featureQueue}><Queue /></View><View style={s.featureFooter}><Text style={[s.small, { flex: 1, maxWidth: '48%' }]}>{task.status === 'VOTING' ? `${poll?.agreeCount ?? 0} / ${poll?.threshold ?? 1} 票赞成` : '确认后留下记录，轮值自动往后一步。'}</Text><Button label={buttonLabel} onPress={action} icon={<ArrowRight size={16} color="#FFF" />} /></View>
      </> : <>
        <View style={s.heading}><Text style={[serif(20), { flex: 1, minWidth: 0 }]} accessibilityRole="header">{task.title}</Text><Text style={{ fontSize: 11, color: state[1], flexShrink: 0 }}>· {state[0]}</Text></View>
        {Boolean(task.description) && <Text style={s.description}>{task.description}</Text>}
        {task.status === 'VOTING' && poll && <View style={s.meter} accessibilityRole="progressbar" accessibilityLabel="赞成票进度" accessibilityValue={{ min: 0, max: poll.threshold, now: poll.agreeCount }}><Text style={s.small}>{poll.agreeCount} 人认为需要打扫 · {poll.threshold} 票通过</Text><View style={s.track}><View style={[s.fill, { width: `${Math.min(1, poll.agreeCount / Math.max(1, poll.threshold)) * 100}%` }]} /></View></View>}
        <View style={s.taskActions}><View style={s.person}><Avatar name={current?.memberName || '—'} color={current?.avatarColor} size={29} /><View><Text style={s.personName}>{current?.memberName || '暂未排班'} 当班{mine ? ' · 你' : ''}</Text><Text style={s.small}>下一位 {next?.memberName || '—'}</Text></View></View><Button label={buttonLabel} variant="secondary" onPress={action} icon={<ArrowRight size={14} color={c.ink} />} /></View>
        <View style={s.heading}><Text style={[s.small, { flex: 1 }]}>{task.status === 'VOTING' ? myVote ? `你已选择${myVote.decision === 'AGREE' ? '需要打扫' : '暂时不用'}` : `${poll?.initiatorName || '室友'} 发起了投票` : last}</Text><Button label="轮值详情" variant="text" onPress={() => open('DETAIL')} icon={<ChevronRight size={13} color={c.muted} />} /></View>
      </>}
    </View>
    <Sheet visible={Boolean(mode)} title={mode === 'START' ? `${task.title}，需要打扫吗？` : mode === 'COMPLETE' ? canComplete ? '收拾好了，确认一下' : '这一轮，等室友完成' : task.title} onClose={close}
      footer={mode === 'START' || mode === 'COMPLETE' && canComplete ? <Button label={mode === 'START' ? leader ? '确认需要打扫' : '发起投票' : mine ? '确认打扫完成' : '代确认完成'} loading={busy} onPress={submit} icon={mode === 'COMPLETE' ? <Check size={17} color="#FFF" /> : undefined} /> : undefined}>
      <Text style={ui.meta}>{task.description || '大家一起照顾这个区域。'}</Text><View style={s.detailPerson}><Avatar name={current?.memberName || '—'} color={current?.avatarColor} /><View style={{ flex: 1 }}><Text>{current?.memberName || '暂未排班'}</Text><Text style={s.small}>{mode === 'START' ? '通过后由这位室友负责' : '本轮当班'}</Text></View><Text style={s.small}>{state[0]}</Text></View><Queue />
      {(mode === 'START' || mode === 'COMPLETE' && canComplete) && <View style={{ marginTop: 24 }}><Text style={ui.label}>{mode === 'START' ? '哪里需要收拾？' : '留句话'} <Text style={ui.meta}>选填</Text></Text><TextInput accessibilityLabel={mode === 'START' ? '打扫原因' : '完成备注'} value={note} onChangeText={setNote} editable={!busy} multiline maxLength={500} style={[ui.input, { minHeight: 94, textAlignVertical: 'top' }]} placeholder={mode === 'START' ? '比如：地面有积水，想请大家确认一下…' : '比如：地漏也顺手清理了…'} placeholderTextColor={c.muted} />
        <Text style={[ui.meta, { marginTop: 14 }]}>{mode === 'START' ? leader ? '你是舍长，确认后会直接进入待打扫。' : '发起后自动记下你的一票赞成，24 小时未通过则结束。' : `本次记录归${mine ? '你' : current?.memberName || '当班人'}${leader && !mine ? '，并注明舍长代确认' : ''}，完成后轮到 ${next?.memberName || '下一位室友'}。`}</Text>
      </View>}
      {mode === 'COMPLETE' && !canComplete && <Text style={[ui.meta, { marginTop: 22 }]}>仅当班室友或舍长可确认完成。完成后记录会归实际当班人。</Text>}
      {mode === 'DETAIL' && <View style={{ marginTop: 24 }}>{task.rosters.map((item, index) => <View key={item.id} style={s.detailRow}><Avatar name={item.memberName} color={item.avatarColor} /><Text style={{ flex: 1 }}>{item.memberName}</Text><Text style={s.small}>{index === task.currentRosterIndex ? '本轮当班' : `顺位 ${index + 1}`}</Text></View>)}<Text style={[ui.meta, { marginTop: 20 }]}>{last}</Text><Text style={[ui.meta, { marginTop: 10 }]}>当班表示下次轮到谁，确认需要打扫后才开始本轮。</Text></View>}
      {Boolean(error) && <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontSize: 13, lineHeight: 22, marginTop: 16 }}>{error}</Text>}
    </Sheet>
  </>;
};
const s = StyleSheet.create({
  feature: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: 14, padding: 22 }, card: { paddingTop: 22, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.line },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }, small: { color: c.muted, fontSize: 11, lineHeight: 20 }, description: { color: c.muted, fontSize: 12, lineHeight: 22 },
  queue: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }, person: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 }, personName: { fontSize: 12, color: c.ink, flexShrink: 1 },
  featureQueue: { borderTopWidth: 1, borderTopColor: c.line, marginTop: 20, paddingTop: 16 }, featureFooter: { flexDirection: 'row', alignItems: 'center', gap: 16, justifyContent: 'space-between', marginTop: 20 },
  taskActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 16 }, meter: { marginTop: 12 }, track: { height: 3, backgroundColor: c.line, marginTop: 8 }, fill: { height: '100%', backgroundColor: c.accent },
  detailPerson: { backgroundColor: c.tonal, borderRadius: 10, padding: 16, marginVertical: 22, flexDirection: 'row', alignItems: 'center', gap: 12 }, detailRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: c.line },
});
