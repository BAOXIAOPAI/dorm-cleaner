import React, { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Check, ChevronDown } from 'lucide-react-native';
import { useDorm } from '../context/DormContext';
import { Avatar, Button, PageHeading, Sheet, Text } from '../ui';
import { colors, serif } from '../ui/theme';
import { CleaningLog } from '../types';

const dateOf = (value: string) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};
const formatDay = (value: string) => {
  const date = dateOf(value);
  return date ? new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(date) : '日期待更新';
};
const formatTime = (value: string) => {
  const date = dateOf(value);
  return date ? new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(date) : '—';
};

export const LogsScreen: React.FC = () => {
  const { logs, currentMember, tasks, members, refreshData, isLoading } = useDorm();
  const wide = useWindowDimensions().width >= 960;
  const [scope, setScope] = useState<'ALL' | 'MINE'>('ALL');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const projects = useMemo(() => {
    const map = new Map(tasks.map((task) => [task.id, task.title]));
    logs.forEach((log) => { if (!map.has(log.taskId)) map.set(log.taskId, log.taskTitle); });
    return [...map].map(([id, title]) => ({ id, title }));
  }, [tasks, logs]);
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const weekLogs = logs.filter((log) => { const date = dateOf(log.cleanedAt); return date && date.getTime() >= cutoff && date.getTime() <= Date.now(); });
  const myWeekCount = weekLogs.filter((log) => log.memberId === currentMember?.id).length;
  const visibleLogs = useMemo(() => logs
    .filter((log) => (scope === 'ALL' || log.memberId === currentMember?.id) && (!projectId || log.taskId === projectId))
    .slice().sort((a, b) => (dateOf(b.cleanedAt)?.getTime() || 0) - (dateOf(a.cleanedAt)?.getTime() || 0)), [logs, scope, currentMember?.id, projectId]);
  const groups = useMemo(() => {
    const map = new Map<string, CleaningLog[]>();
    visibleLogs.forEach((log) => {
      const key = formatDay(log.cleanedAt);
      map.set(key, [...(map.get(key) || []), log]);
    });
    return [...map];
  }, [visibleLogs]);
  const projectTitle = projects.find((project) => project.id === projectId)?.title || '全部项目';

  return <View style={styles.page}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={isLoading} onRefresh={refreshData} colors={[colors.accent]} tintColor={colors.accent} />}>
      <PageHeading title="每一点付出，都记得" subtitle="打扫记录归实际当班人，舍长代确认也会注明。" />
      <View style={styles.summary}><View style={styles.stats}><View style={styles.stat}><Text style={styles.number}>{weekLogs.length}<Text style={styles.unit}> 次</Text></Text><Text style={styles.meta}>近 7 天 · 一起完成</Text></View><View style={styles.stat}><Text style={styles.number}>{myWeekCount}<Text style={styles.unit}> 次</Text></Text><Text style={styles.meta}>近 7 天 · 你的付出</Text></View></View><Text style={styles.summaryNote}>小事不大，每一次都让这里更舒服一点。</Text></View>
      <View style={[styles.columns, wide && styles.wideColumns]}>
        <View style={styles.mainColumn}>
          <View style={styles.toolbar}>
            <View style={styles.tabs}>
              {(['ALL', 'MINE'] as const).map((value) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: scope === value }} onPress={() => setScope(value)} style={({ pressed }) => [styles.tab, scope === value && styles.tabActive, pressed && styles.pressed]}><Text style={[styles.tabText, scope === value && styles.activeText]}>{value === 'ALL' ? '全部记录' : '我的记录'}</Text></Pressable>)}
            </View>
            <Button label={projectTitle} variant="secondary" icon={<ChevronDown size={15} color={colors.ink} />} style={styles.projectButton} onPress={() => setFilterOpen(true)} />
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.resultCount}>{scope === 'MINE' ? '你的' : '全部'}打扫记录 · 共 {visibleLogs.length} 次{projectId ? ` · ${projectTitle}` : ''}</Text>
          {!visibleLogs.length ? <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{logs.length ? '这个筛选下，还没有记录' : '这里还没有打扫记录'}</Text>
            <Text style={styles.emptyCopy}>{logs.length ? '可以切回全部记录，看看室友完成的小事。' : '完成一轮清洁后，记录会出现在这里。'}</Text>
            {Boolean(logs.length) && <Button label="查看全部记录" variant="secondary" onPress={() => { setScope('ALL'); setProjectId(null); }} />}
          </View> : groups.map(([day, items]) => <View key={day} style={styles.daySection}>
            <Text accessibilityRole="header" style={styles.dayHeading}>{day}</Text>
            {items.map((log) => {
              const member = members.find((item) => item.id === log.memberId);
              return <View key={log.id} style={styles.record}>
                <Avatar name={log.memberName} color={member?.avatarColor} size={34} />
                <View style={styles.recordMain}><Text style={styles.taskTitle}>{log.taskTitle}</Text><Text style={styles.recordCopy}>{log.memberName} 完成了本轮打扫</Text>{Boolean(log.note) && <Text style={styles.recordNote}>{log.note}</Text>}</View>
                <View style={styles.recordTime}><Text style={styles.time}>{formatTime(log.cleanedAt)}</Text><Text style={styles.completed}>已完成</Text></View>
              </View>;
            })}
          </View>)}
        </View>
        <View style={[styles.aside, wide && styles.wideAside]}>
          <View style={styles.roomPanel}><Text style={styles.panelTitle}>近 7 天，大家的小事</Text>
            {members.map((member) => <View key={member.id} style={styles.memberRow}><Avatar name={member.name} color={member.avatarColor} size={30} /><Text style={styles.memberName}>{member.name}</Text><Text style={styles.memberCount}>{weekLogs.filter((log) => log.memberId === member.id).length}<Text style={styles.unit}> 次</Text></Text></View>)}
            {!members.length && <Text style={styles.meta}>室友信息暂未载入，可下拉刷新。</Text>}
            <Text style={styles.panelNote}>每一次打扫，都让合住更舒服。</Text>
          </View>
          <View style={styles.explanation}><Text style={styles.explanationTitle}>记录的是谁？</Text><Text style={styles.explanationCopy}>记录留给本轮实际当班人。舍长代确认时，也会注明是谁帮忙确认。</Text></View>
        </View>
      </View>
    </ScrollView>
    <Sheet visible={filterOpen} title="按清洁项目查看" onClose={() => setFilterOpen(false)}>
      {[{ id: null, title: '全部项目' }, ...projects].map((project) => <Pressable key={project.id || 'all-projects'} accessibilityRole="radio" accessibilityState={{ checked: projectId === project.id }} onPress={() => { setProjectId(project.id); setFilterOpen(false); }} style={({ pressed }) => [styles.projectOption, pressed && styles.pressed]}><Text style={styles.projectName}>{project.title}</Text>{projectId === project.id && <Check size={18} color={colors.accent} />}</Pressable>)}
    </Sheet>
  </View>;
};

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper }, content: { width: '100%', maxWidth: 1240, alignSelf: 'center', padding: 22, paddingTop: 24, paddingBottom: 40 },
  summary: { padding: 20, backgroundColor: colors.tonal, borderRadius: 8, marginTop: 24, marginBottom: 30 }, stats: { flexDirection: 'row', gap: 30 }, stat: { flex: 1, minWidth: 0 }, number: { fontSize: 28, color: colors.ink, lineHeight: 40, fontVariant: ['tabular-nums'] }, unit: { fontSize: 12, color: colors.muted }, meta: { fontSize: 12, lineHeight: 21, color: colors.muted }, summaryNote: { color: colors.muted, fontSize: 12, lineHeight: 21, marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line },
  columns: { gap: 30 }, wideColumns: { flexDirection: 'row', gap: 54, alignItems: 'flex-start' }, mainColumn: { flex: 1, minWidth: 0 }, aside: { width: '100%' }, wideAside: { width: 280 },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 20 }, tabs: { flexDirection: 'row', gap: 18, flexShrink: 0 }, tab: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 2, borderBottomWidth: 1, borderBottomColor: 'transparent' }, tabActive: { borderBottomColor: colors.ink }, tabText: { fontSize: 12, color: colors.muted }, activeText: { color: colors.ink }, pressed: { backgroundColor: colors.tonal }, projectButton: { maxWidth: '100%', flexShrink: 1 },
  resultCount: { color: colors.muted, fontSize: 12, lineHeight: 21, marginBottom: 20 }, daySection: { marginBottom: 28 }, dayHeading: { fontSize: 12, lineHeight: 22, color: colors.muted, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  record: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 20, borderBottomWidth: 1, borderBottomColor: colors.line }, recordMain: { flex: 1, minWidth: 0 }, taskTitle: { ...serif(18), marginBottom: 4 }, recordCopy: { fontSize: 12, lineHeight: 21, color: colors.muted }, recordNote: { fontSize: 12, lineHeight: 22, color: colors.muted, marginTop: 8 }, recordTime: { alignItems: 'flex-end', minWidth: 40, gap: 5, paddingTop: 3 }, time: { fontSize: 11, color: colors.muted, fontVariant: ['tabular-nums'] }, completed: { fontSize: 11, color: colors.muted },
  empty: { backgroundColor: colors.tonal, padding: 24, borderRadius: 10, gap: 16, marginBottom: 16 }, emptyTitle: { ...serif(21) }, emptyCopy: { color: colors.muted, fontSize: 13, lineHeight: 23 },
  roomPanel: { backgroundColor: colors.tonal, borderRadius: 10, padding: 22 }, panelTitle: { ...serif(22), marginBottom: 20 }, memberRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56 }, memberName: { flex: 1, minWidth: 0, fontSize: 13, color: colors.ink, lineHeight: 22 }, memberCount: { fontSize: 15, color: colors.ink, fontVariant: ['tabular-nums'] }, panelNote: { fontSize: 12, lineHeight: 22, color: colors.muted, marginTop: 16 },
  explanation: { marginTop: 24 }, explanationTitle: { ...serif(22), marginBottom: 12 }, explanationCopy: { fontSize: 12, lineHeight: 24, color: colors.muted },
  projectOption: { flexDirection: 'row', gap: 16, alignItems: 'center', minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: 12, paddingHorizontal: 2 }, projectName: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 14, lineHeight: 23 },
});
