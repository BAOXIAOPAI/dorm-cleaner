import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { ArrowRight, Check, ChevronRight } from 'lucide-react-native';
import { Task } from '../types';
import { useDorm } from '../context/DormContext';
import { useFeedback } from './FeedbackProvider';
import { Avatar, Button, Sheet, Text, ui } from '../ui';
import { colors as c, serif } from '../ui/theme';

export const taskPerson = (task: Task) => task.rosters[task.currentRosterIndex] || task.rosters[0];
export const TaskCard: React.FC<{ task: Task; onOpenPoll: (task: Task) => void }> = ({ task, onOpenPoll }) => {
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
  const buttonLabel = task.status === 'CLEAN' ? '发起投票' : task.status === 'VOTING' ? myVote ? '查看投票' : '参与投票' : canComplete ? leader && !mine ? '代确认完成' : '确认完成' : '查看进展';
  const Queue = () => <View style={s.queue}><View style={s.person}><Text style={s.small}>当班</Text><Avatar name={current?.memberName || '—'} color={current?.avatarColor} size={27} /><Text style={s.personName}>{current?.memberName || '暂未排班'}</Text></View><ArrowRight size={14} color={c.muted} aria-hidden /><View style={s.person}><Text style={s.small}>下一位</Text><Avatar name={next?.memberName || '—'} color={next?.avatarColor} size={27} /><Text style={s.personName}>{next?.memberName || '暂未排班'}</Text></View></View>;
  return <>
    <View style={s.card}>
      <View style={s.heading}>
        <Pressable accessibilityRole="button" accessibilityLabel={`查看${task.title}详情`} onPress={() => open('DETAIL')} style={s.titleButton}>
          <Text style={[serif(20), { flex: 1, minWidth: 0 }]}>{task.title}</Text><ChevronRight size={15} color={c.muted} aria-hidden />
        </Pressable>
        <Text style={{ fontSize: 12, color: state[1], flexShrink: 0 }}>{state[0]}</Text>
      </View>
      <View style={s.taskActions}><View style={[s.person, { flex: 1, minWidth: 0 }]}><Avatar name={current?.memberName || '—'} color={current?.avatarColor} size={26} /><Text style={s.personName}>{mine ? '你' : current?.memberName || '暂未排班'} · 当班</Text></View><Button label={buttonLabel} variant={task.status === 'CLEAN' ? 'secondary' : 'primary'} onPress={action} /></View>
      {task.status === 'VOTING' && poll && <Text style={[s.small, { marginTop: 8 }]}>{poll.agreeCount} / {poll.threshold} 票赞成{myVote ? ' · 已投票' : ''}</Text>}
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
  titleButton: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  card: { paddingTop: 22, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: c.line },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }, small: { color: c.muted, fontSize: 11, lineHeight: 20 }, description: { color: c.muted, fontSize: 12, lineHeight: 22 },
  queue: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' }, person: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 }, personName: { fontSize: 12, color: c.ink, flexShrink: 1 },
  taskActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 4 },
  detailPerson: { backgroundColor: c.tonal, borderRadius: 10, padding: 16, marginVertical: 22, flexDirection: 'row', alignItems: 'center', gap: 12 }, detailRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: c.line },
});
