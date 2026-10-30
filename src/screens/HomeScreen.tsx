import React, { useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Plus } from 'lucide-react-native';
import { useDorm } from '../context/DormContext';
import { TaskCard, taskPerson } from '../components/TaskCard';
import { PollModal } from '../components/PollModal';
import { Button, Text, ui } from '../ui';
import { colors as c, serif } from '../ui/theme';
import { taskPriority } from '../utils/taskList';

export const HomeScreen: React.FC<{ onOpenManage?: (create?: boolean) => void; focus?: { taskId: string; pollId: string; request: number } | null }> = ({ onOpenManage, focus }) => {
  const { tasks, currentMember, isLoading, refreshData } = useDorm();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'mine'>('all');
  const scroll = useRef<ScrollView>(null), focusedRequest = useRef(0);
  useEffect(() => {
    if (!focus || focusedRequest.current === focus.request) return;
    const task = tasks.find(item => item.id === focus.taskId);
    if (!task) return;
    focusedRequest.current = focus.request; setFilter('all');
    if (task.status === 'VOTING' && task.activePoll?.id === focus.pollId) setSelectedId(task.id);
  }, [focus, tasks]);
  const selected = tasks.find(task => task.id === selectedId) || null;
  useEffect(() => { if (selectedId && selected?.status !== 'VOTING') setSelectedId(null); }, [selectedId, selected?.status]);
  const leader = currentMember?.role === 'LEADER';
  const pending = tasks.filter(task => task.status === 'PENDING_CLEAN').length;
  const voting = tasks.filter(task => task.status === 'VOTING').length;
  const shown = tasks.filter(task => filter === 'all' || (filter === 'active' ? task.status !== 'CLEAN' :
    taskPerson(task)?.memberId === currentMember?.id || task.status === 'VOTING' &&
    (!task.activePoll?.eligibleMemberIds || task.activePoll.eligibleMemberIds.includes(currentMember?.id || ''))))
    .sort((a, b) => taskPriority(a, currentMember?.id) - taskPriority(b, currentMember?.id));
  const summary = pending || voting ? [pending ? `${pending} 项待打扫` : '', voting ? `${voting} 项投票中` : ''].filter(Boolean).join(' · ') : `${tasks.length} 项任务`;
  return <View style={ui.page}><ScrollView ref={scroll} contentContainerStyle={[ui.content, s.content]} refreshControl={<RefreshControl refreshing={isLoading} onRefresh={refreshData} colors={[c.accent]} tintColor={c.accent} />}>
    <View style={s.header}><View><Text accessibilityRole="header" style={serif(28)}>清洁任务</Text><Text style={s.summary}>{summary}</Text></View>
      {leader && tasks.length > 0 && <Button label="新建任务" onPress={() => onOpenManage?.(true)} icon={<Plus size={16} color={c.surface} />} />}
    </View>
    {tasks.length > 0 && <View style={s.filters}>{[{ id: 'all' as const, label: '全部' }, { id: 'active' as const, label: '待处理' }, { id: 'mine' as const, label: '与我有关' }].map(choice => <Pressable key={choice.id} accessibilityRole="button" accessibilityState={{ selected: filter === choice.id }} onPress={() => setFilter(choice.id)} style={[s.filter, filter === choice.id && { borderBottomColor: c.ink }]}><Text style={{ fontSize: 14, color: filter === choice.id ? c.ink : c.muted }}>{choice.label}</Text></Pressable>)}</View>}
    {shown.map(task => <View key={task.id} onLayout={event => { if (focus?.taskId === task.id) scroll.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 12), animated: true }); }}><TaskCard task={task} onOpenPoll={item => setSelectedId(item.id)} /></View>)}
    {!shown.length && <View style={s.empty}><Text style={serif(23)}>{tasks.length ? '暂无匹配任务' : '还没有清洁任务'}</Text>
      <Text style={s.emptyCopy}>{tasks.length ? '试试查看全部任务。' : leader ? '按你们的需要，添加第一项。' : '等待舍长添加任务。'}</Text>
      {tasks.length ? <Button label="查看全部" variant="secondary" onPress={() => setFilter('all')} /> : leader && <Button label="新建任务" onPress={() => onOpenManage?.(true)} icon={<Plus size={16} color={c.surface} />} />}
    </View>}
  </ScrollView><PollModal visible={Boolean(selected)} task={selected} onClose={() => setSelectedId(null)} /></View>;
};
const s = StyleSheet.create({
  content: { paddingTop: 20, maxWidth: 960 }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 12 },
  summary: { fontSize: 13, color: c.muted, marginTop: 6, lineHeight: 21 }, filters: { flexDirection: 'row', gap: 26, borderBottomWidth: 1, borderBottomColor: c.line },
  filter: { minHeight: 48, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: 'transparent' },
  empty: { alignItems: 'flex-start', paddingVertical: 40, gap: 16 }, emptyCopy: { color: c.muted, fontSize: 14, lineHeight: 23 },
});
