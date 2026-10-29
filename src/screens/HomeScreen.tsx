import React, { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ArrowRight, CheckCircle2 } from 'lucide-react-native';
import { useDorm } from '../context/DormContext';
import { TaskCard, taskPerson } from '../components/TaskCard';
import { PollModal } from '../components/PollModal';
import { Avatar, Brand, Button, Text, ui } from '../ui';
import { colors as c, serif } from '../ui/theme';

export const HomeScreen: React.FC<{ onOpenManage?: () => void; onOpenLogs?: () => void }> = ({ onOpenManage, onOpenLogs }) => {
  const { tasks, members, logs, currentMember, isLoading, refreshData } = useDorm();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'mine' | 'clean'>('all');
  const wide = useWindowDimensions().width >= 900;
  const selected = tasks.find(task => task.id === selectedId) || null;
  useEffect(() => { if (selectedId && selected?.status !== 'VOTING') setSelectedId(null); }, [selectedId, selected?.status]);
  const myTasks = tasks.filter(task => task.status === 'PENDING_CLEAN' && taskPerson(task)?.memberId === currentMember?.id);
  const activeVotes = tasks.filter(task => task.status === 'VOTING');
  const needsVote = activeVotes.find(task => (!task.activePoll?.eligibleMemberIds || task.activePoll.eligibleMemberIds.includes(currentMember?.id || '')) && !task.activePoll?.votes.some(vote => vote.memberId === currentMember?.id));
  const focus = myTasks[0] || needsVote || tasks.find(task => task.status === 'PENDING_CLEAN') || activeVotes[0];
  const related = tasks.filter(task => taskPerson(task)?.memberId === currentMember?.id || task.status === 'VOTING' && (!task.activePoll?.eligibleMemberIds || task.activePoll.eligibleMemberIds.includes(currentMember?.id || '')));
  const clean = tasks.filter(task => task.status === 'CLEAN');
  const shown = filter === 'mine' ? related : filter === 'clean' ? clean : tasks;
  const choices = [{ id: 'all' as const, label: '全部', count: tasks.length }, { id: 'mine' as const, label: '与我有关', count: related.length }, { id: 'clean' as const, label: '目前整洁', count: clean.length }];
  const latest = [...logs].sort((a, b) => b.cleanedAt.localeCompare(a.cleanedAt)).slice(0, 3);
  const intro = myTasks.length ? `今天有 ${myTasks.length} 件小事等你完成。` : activeVotes.length ? `寝室里有 ${activeVotes.length} 项投票正在进行。` : '这会儿没有待你处理的小事。';
  return <View style={ui.page}><ScrollView contentContainerStyle={[ui.content, wide && { paddingHorizontal: 40, paddingTop: 48 }]} refreshControl={<RefreshControl refreshing={isLoading} onRefresh={refreshData} colors={[c.accent]} tintColor={c.accent} />}>
    <View style={[s.hero, wide && s.heroWide]}><View style={wide ? { flex: 1 } : undefined}>
      <Text accessibilityRole="header" style={serif(wide ? 64 : 42)}>住在一起，{'\n'}小事一起。</Text>
      <Text style={s.intro}>{currentMember?.name}，{intro}{'\n'}脏了投一票，干净了换下一位。</Text>
      {wide && <View style={[ui.row, { marginTop: 30 }]}><View style={{ flexDirection: 'row' }}>{members.slice(0, 6).map((member, index) => <View key={member.id} style={{ marginLeft: index ? -6 : 0 }}><Avatar name={member.name} color={member.avatarColor} size={28} /></View>)}</View><Button label={`${members.length} 位室友，一起分担`} variant="text" onPress={() => onOpenManage?.()} icon={<ArrowRight size={15} color={c.ink} />} /></View>}
    </View><View style={wide ? { flex: 1 } : undefined}>{focus ? <TaskCard key={focus.id} task={focus} featured onOpenPoll={task => setSelectedId(task.id)} /> : <View style={s.quietCard}><Text style={ui.meta}>{tasks.length ? '这会儿，干干净净' : '一起开始第一轮'}</Text><Text style={[serif(26), { marginVertical: 18 }]}>{tasks.length ? '小事做完，安心休息。' : '添一件清洁小事。'}</Text><Text style={ui.meta}>{tasks.length ? '没有待处理的清洁事项。发现哪里需要打扫，随时发起投票。' : '由舍长添加清洁项目，室友就能按顺序一起分担。'}</Text><View style={{ marginTop: 20 }}><Button label="看看排班" variant="secondary" onPress={() => onOpenManage?.()} /></View></View>}</View></View>
    <View style={[s.sections, wide && s.sectionsWide]}><View style={{ flex: 1, minWidth: 0 }}><View style={s.sectionHead}><View><Text style={serif(24)} accessibilityRole="header">寝室近况</Text><Text style={[ui.meta, { marginTop: 7 }]}>{new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())} · {tasks.length} 项清洁轮值</Text></View><Button label="查看排班" variant="text" onPress={() => onOpenManage?.()} icon={<ArrowRight size={15} color={c.ink} />} /></View>
      <View style={s.filters}>{choices.map(choice => <Pressable key={choice.id} accessibilityRole="button" accessibilityState={{ selected: filter === choice.id }} onPress={() => setFilter(choice.id)} style={[s.filter, filter === choice.id && { borderBottomColor: c.ink }]}><Text style={{ fontSize: 12, color: filter === choice.id ? c.ink : c.muted }}>{choice.label} {choice.count}</Text></Pressable>)}</View>
      {shown.map(task => <TaskCard key={task.id} task={task} onOpenPoll={item => setSelectedId(item.id)} />)}
      {!shown.length && <View style={s.empty}><Text style={serif(21)}>这里还没有清洁项目</Text><Text style={[ui.meta, { marginTop: 12 }]}>{filter === 'all' ? '舍长可以在排班页添加第一项清洁轮值。' : '这个分类下暂无项目，可以先看看全部。'}</Text>{filter !== 'all' && <Button label="查看全部" variant="text" onPress={() => setFilter('all')} />}</View>}
    </View><View style={wide ? { width: 280 } : undefined}>
      <View style={s.sectionHead}><Text style={{ fontSize: 14 }}>最近的小事</Text><Button label="全部" variant="text" onPress={() => onOpenLogs?.()} icon={<ArrowRight size={15} color={c.ink} />} /></View>
      {latest.map(log => <View key={log.id} style={s.recent}><CheckCircle2 size={17} color={c.muted} aria-hidden /><View style={{ flex: 1 }}><Text style={{ fontSize: 13, lineHeight: 23 }}>{log.memberName} 打扫了{log.taskTitle}</Text><Text style={ui.meta}>{new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(log.cleanedAt))}</Text></View></View>)}
      {!latest.length && <Text style={ui.meta}>完成第一件小事后，这里会留下记录。</Text>}
      <View style={s.sharedNote}><Brand compact /><Text style={[serif(25), { marginTop: 18 }]}>小事不大，{'\n'}每个人都算数。</Text><Text style={[ui.meta, { marginTop: 16 }]}>半数赞成，或舍长同意。{'\n'}打扫完成，再交给下一位。</Text></View>
    </View></View>
    <View style={s.footer}><Text style={serif(18)}>一起照顾好，这一间。</Text><Text style={ui.meta}>合住 · 清洁协作</Text></View>
  </ScrollView><PollModal visible={Boolean(selected)} task={selected} onClose={() => setSelectedId(null)} /></View>;
};
const s = StyleSheet.create({
  hero: { gap: 28, marginBottom: 36 }, heroWide: { flexDirection: 'row', alignItems: 'center', gap: 70, marginBottom: 64 }, intro: { fontSize: 13, lineHeight: 25, color: c.muted, marginTop: 18 },
  quietCard: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: 14, padding: 24 }, sections: { gap: 32, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 28 }, sectionsWide: { flexDirection: 'row', gap: 60, paddingTop: 40 }, sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  filters: { flexDirection: 'row', gap: 26, borderBottomWidth: 1, borderBottomColor: c.line }, filter: { minHeight: 48, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: 'transparent' }, empty: { paddingVertical: 32 },
  recent: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 14 }, sharedNote: { backgroundColor: c.tonal, borderRadius: 8, padding: 24, marginTop: 28 }, footer: { borderTopWidth: 1, borderTopColor: c.line, marginTop: 40, paddingTop: 24, gap: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
});
