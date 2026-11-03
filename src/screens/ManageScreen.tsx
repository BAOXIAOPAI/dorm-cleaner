import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { ArrowDown, ArrowUp, Check, Copy, Plus } from 'lucide-react-native';
import { useDorm } from '../context/DormContext';
import { useFeedback } from '../components/FeedbackProvider';
import { Avatar, Button, PageHeading, Sheet, Text } from '../ui';
import { colors, fonts, serif } from '../ui/theme';
import { Task } from '../types';
import { APP_CONFIG } from '../config';

const orderedRoster = (task: Task) => [
  ...task.rosters.slice(task.currentRosterIndex), ...task.rosters.slice(0, task.currentRosterIndex),
];

export const ManageScreen: React.FC<{ initialCreate?: boolean }> = ({ initialCreate = false }) => {
  const { currentDorm, currentMember, members, tasks, createTask, updateRoster, refreshData, isLoading, isMockMode } = useDorm();
  const { notify, confirm } = useFeedback();
  const wide = useWindowDimensions().width >= 960;
  const isLeader = currentMember?.role === 'LEADER';
  const [adding, setAdding] = useState(initialCreate && isLeader);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [participants, setParticipants] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [initialOrder, setInitialOrder] = useState<string[]>([]);
  const [editError, setEditError] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const lock = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleInput = useRef<TextInput>(null);
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current); }, []);
  const editingTask = tasks.find((task) => task.id === editingId);
  const flexible = (APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST) || isMockMode;
  const canSaveOrder = Boolean(isLeader && editingTask && (flexible || editingTask.status === 'CLEAN'));
  const dirtyOrder = order.join('|') !== initialOrder.join('|');

  const closeAdd = async () => {
    if (saving) return;
    if ((title.trim() || description.trim()) && !await confirm('还没保存，要离开吗？', '这次填写的项目内容会被放弃。', '放弃修改')) return;
    setAdding(false); setTitle(''); setDescription(''); setParticipants([]); setFormError('');
  };
  const closeEdit = async () => {
    if (saving) return;
    if (dirtyOrder && !await confirm('还没保存，要离开吗？', '这次调整的轮值顺序会被放弃。', '放弃修改')) return;
    setEditingId(null); setEditError('');
  };
  const create = async () => {
    if (lock.current) return;
    if (!title.trim()) { setFormError('请输入任务名称。'); titleInput.current?.focus(); return; }
    if (flexible && !participants.length) { setFormError('请至少选择一位参与人。'); return; }
    lock.current = true; setSaving(true); setFormError('');
    try {
      await createTask(title.trim(), description.trim(), flexible ? participants : members.map((member) => member.id));
      setAdding(false); setTitle(''); setDescription(''); setParticipants([]);
    } catch (error) { setFormError(error instanceof Error ? error.message : '创建失败，请重试；填写的内容已保留。'); }
    finally { lock.current = false; setSaving(false); }
  };
  const edit = (task: Task) => {
    if (!isLeader || (!flexible && task.status !== 'CLEAN')) return;
    const ids = orderedRoster(task).map((item) => item.memberId);
    setOrder(ids); setInitialOrder(ids); setEditingId(task.id); setEditError('');
  };
  const move = (index: number, step: number) => {
    if (saving) return;
    const target = index + step;
    if (target < 0 || target >= order.length) return;
    setOrder((previous) => { const next = [...previous]; [next[index], next[target]] = [next[target], next[index]]; return next; });
  };
  const saveOrder = async () => {
    if (lock.current || !editingId) return;
    if (!canSaveOrder) { setEditError('本轮状态已更新，完成或结束投票后再调整。草稿仍保留。'); return; }
    if (!order.length) { setEditError('请至少选择一位参与人。'); return; }
    lock.current = true;
    if (flexible && !await confirm('立即更新排班？', `保存后由 ${members.find(m => m.id === order[0])?.name || '第一位室友'} 当班，之后依次轮换。进行中的投票保留已有选票和门槛；待打扫任务也立即改派。`, '立即生效')) { lock.current = false; return; }
    setSaving(true); setEditError('');
    try { await updateRoster(editingId, order); setEditingId(null); }
    catch (error) { setEditError(error instanceof Error ? error.message : '保存失败，请重试；新顺序已保留。'); }
    finally { lock.current = false; setSaving(false); }
  };
  const shareCode = async () => {
    if (!currentDorm) return;
    const code = currentDorm.code;
    try {
      if (Platform.OS === 'web') {
        const clipboard = (globalThis as typeof globalThis & { navigator?: { clipboard?: { writeText: (value: string) => Promise<void> } } }).navigator?.clipboard;
        if (!clipboard) { notify('寝室邀请码', `${code}，请记下此码并分享给室友。`); return; }
        await clipboard.writeText(code); setCopied(true);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopied(false), 2500);
      } else await Share.share({ message: `加入「${currentDorm.name}」，寝室邀请码：${code}` });
    } catch { notify('寝室邀请码', `${code}，请记下此码并分享给室友。`); }
  };

  return <View style={styles.page}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={isLoading} onRefresh={refreshData} colors={[colors.accent]} tintColor={colors.accent} />}>
      <PageHeading title="排班" subtitle={`${members.length} 位室友 · ${tasks.length} 项任务`} action={isLeader ? <Button label="新建任务" icon={<Plus size={16} color={colors.surface} />} onPress={() => { setFormError(''); setAdding(true); }} /> : undefined} />
      <View style={[styles.columns, wide && styles.wideColumns]}>
        <View style={styles.mainColumn}>
          {!tasks.length && <View style={styles.empty}><Text style={styles.emptyTitle}>还没有清洁项目</Text><Text style={styles.emptyCopy}>{isLeader ? '按需要添加任务。' : '舍长添加项目后，这里会显示轮值顺序。'}</Text>{isLeader && <Button label="新建任务" variant="secondary" onPress={() => setAdding(true)} />}</View>}
          {tasks.map((task) => <View key={task.id} style={styles.rosterSection}>
            <View style={styles.taskHeader}><Text style={styles.taskTitle}>{task.title}</Text>{isLeader && (flexible || task.status === 'CLEAN') ? <Button label={flexible ? '管理排班' : '调整顺序'} variant="text" onPress={() => edit(task)} /> : <Text style={[styles.status, task.status !== 'CLEAN' && styles.activeStatus]}>{task.status === 'CLEAN' ? '目前整洁' : task.status === 'VOTING' ? '投票中' : '待打扫'}</Text>}</View>
            {Boolean(task.description) && <Text style={styles.meta}>{task.description}</Text>}
            <View style={styles.queue}>
              {orderedRoster(task).map((item, index) => <View key={item.memberId} style={styles.queuePerson}>
                <View style={[styles.avatarFrame, index === 0 && styles.currentAvatar]}><Avatar name={item.memberName} color={item.avatarColor} size={38} /></View>
                <Text style={styles.queueName}>{item.memberName}</Text><Text style={[styles.queueLabel, index === 0 && styles.currentLabel]}>{index === 0 ? '本轮当班' : index === 1 ? '下一位' : `第 ${index + 1} 位`}</Text>
              </View>)}
            </View>
            <Text style={styles.note}>{flexible ? `${task.status === 'VOTING' ? '投票中 · ' : task.status === 'PENDING_CLEAN' ? '待打扫 · ' : ''}仅所选室友参与；舍长可随时调整参与人和当班。` : task.status !== 'CLEAN' ? '本轮结束后可调整排班' : ''}</Text>
          </View>)}
        </View>
        <View style={[styles.aside, wide && styles.wideAside]}>
          <View style={styles.roomPanel}><Text style={styles.roomName}>{currentDorm?.name}</Text>
            <View style={styles.members}>{members.map((member) => <View key={member.id} style={styles.memberRow}><Avatar name={member.name} color={member.avatarColor} size={32} /><Text style={styles.memberName}>{member.name}</Text><Text style={styles.role}>{member.id === currentMember?.id ? (member.role === 'LEADER' ? '你 · 舍长' : '你') : member.role === 'LEADER' ? '舍长' : '室友'}</Text></View>)}</View>
            <View style={styles.invite}><View style={styles.inviteCode}><Text style={styles.meta}>寝室邀请码</Text><Text selectable style={styles.code}>{currentDorm?.code}</Text></View><Button label={copied ? '已复制' : Platform.OS === 'web' ? '复制码' : '分享码'} variant="text" icon={copied ? <Check size={15} color={colors.positive} /> : <Copy size={15} color={colors.ink} />} onPress={shareCode} /></View>
            <Text style={styles.note}>室友用邀请码、昵称和个人 PIN 加入。</Text>
          </View>

        </View>
      </View>
    </ScrollView>
    <Sheet visible={adding} title="新建任务" onClose={() => { void closeAdd(); }} footer={<Button label={saving ? '正在创建…' : '创建任务'} loading={saving} disabled={saving} onPress={() => { void create(); }} />}>
      <Text style={styles.sheetCopy}>{flexible ? '选择负责这项任务的室友。可只选一人；新加入的室友不会自动加入此任务。' : '默认所有室友参与，按当前成员顺序轮值。'}</Text>
      <Text style={styles.label}>项目名称</Text><TextInput ref={titleInput} accessibilityLabel="项目名称" style={styles.input} value={title} onChangeText={(value) => { setTitle(value); setFormError(''); }} editable={!saving} maxLength={100} placeholder="比如：公共冰箱…" placeholderTextColor={colors.muted} autoCapitalize="none" />
      <Text style={styles.label}>打扫范围 · 选填</Text><TextInput accessibilityLabel="打扫范围，选填" style={[styles.input, styles.multiline]} value={description} onChangeText={setDescription} editable={!saving} maxLength={500} placeholder="需要打扫哪些地方…" placeholderTextColor={colors.muted} multiline textAlignVertical="top" />
      {flexible && <><Text style={styles.label}>参与人 · 至少一位</Text>{members.map(member => <Pressable key={member.id} accessibilityRole="checkbox" accessibilityLabel={`让${member.name}参与新任务`} accessibilityState={{ checked: participants.includes(member.id), disabled: saving }} disabled={saving} style={styles.editRow} onPress={() => { setParticipants(ids => ids.includes(member.id) ? ids.filter(id => id !== member.id) : [...ids, member.id]); setFormError(''); }}><View style={[styles.checkBox, participants.includes(member.id) && styles.checked]}>{participants.includes(member.id) && <Check size={16} color={colors.surface} />}</View><Avatar name={member.name} color={member.avatarColor} size={32} /><Text style={styles.editName}>{member.name}</Text></Pressable>)}<Text style={styles.sheetNote}>按勾选顺序开始轮值，创建后可随时调整。</Text></>}
      {Boolean(formError) && <Text accessibilityLiveRegion="polite" style={styles.error}>{formError}</Text>}
    </Sheet>
    <Sheet visible={Boolean(editingId)} title={`调整${editingTask?.title || '项目'}轮值`} onClose={() => { void closeEdit(); }} footer={<Button label={saving ? '正在保存…' : flexible ? '保存并立即生效' : '保存顺序'} loading={saving} disabled={saving || !canSaveOrder || !dirtyOrder || !order.length} onPress={() => { void saveOrder(); }} />}>
      <Text style={styles.sheetCopy}>{flexible ? '选择参与人，再移动顺序。第一位立即成为当班人，投票中或待打扫也可调整。' : '移动室友安排先后，本轮当班人保持不变。'}</Text>
      {flexible && <View style={{ marginBottom: 20 }}>{members.map(member => <Pressable key={member.id} accessibilityRole="checkbox" accessibilityLabel={`让${member.name}参与此任务`} accessibilityState={{ checked: order.includes(member.id), disabled: saving }} disabled={saving} style={styles.editRow} onPress={() => setOrder(ids => ids.includes(member.id) ? ids.filter(id => id !== member.id) : [...ids, member.id])}><View style={[styles.checkBox, order.includes(member.id) && styles.checked]}>{order.includes(member.id) && <Check size={16} color={colors.surface} />}</View><Text style={styles.editName}>{member.name}</Text></Pressable>)}</View>}
      {order.map((id, index) => {
        const item = editingTask?.rosters.find((entry) => entry.memberId === id);
        const person = members.find((entry) => entry.id === id);
        const name = item?.memberName || person?.name || '室友';
        const current = flexible ? index === 0 : editingTask?.rosters[editingTask.currentRosterIndex]?.memberId === id;
        return <View key={id} style={styles.editRow}><Text style={styles.orderIndex}>{index + 1}</Text><Avatar name={name} color={item?.avatarColor || person?.avatarColor} size={32} /><View style={styles.editPerson}><Text style={styles.editName}>{name}</Text>{current && <Text style={styles.note}>本轮当班</Text>}</View><Pressable accessibilityRole="button" accessibilityLabel={`将${name}向前移动`} accessibilityState={{ disabled: index === 0 || saving || !canSaveOrder }} disabled={index === 0 || saving || !canSaveOrder} onPress={() => move(index, -1)} style={({ pressed }) => [styles.moveButton, (index === 0 || !canSaveOrder) && styles.disabledMove, pressed && styles.pressed]}><ArrowUp size={18} color={colors.ink} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`将${name}向后移动`} accessibilityState={{ disabled: index === order.length - 1 || saving || !canSaveOrder }} disabled={index === order.length - 1 || saving || !canSaveOrder} onPress={() => move(index, 1)} style={({ pressed }) => [styles.moveButton, (index === order.length - 1 || !canSaveOrder) && styles.disabledMove, pressed && styles.pressed]}><ArrowDown size={18} color={colors.ink} /></Pressable></View>;
      })}
      <Text style={styles.sheetNote}>{flexible ? `保存后由 ${members.find(m => m.id === order[0])?.name || '所选第一位室友'} 立即当班。未选中的室友不参加此任务；已完成记录不变。` : canSaveOrder ? `保存后仍由 ${editingTask?.rosters[editingTask.currentRosterIndex]?.memberName || '原当班人'} 当班，之后按新顺序轮换。` : '本轮状态已更新，结束后再调整。你编辑的顺序暂时保留。'}</Text>
      {Boolean(editError) && <Text accessibilityLiveRegion="polite" style={styles.error}>{editError}</Text>}
    </Sheet>
  </View>;
};

const styles = StyleSheet.create({
  checkBox: { width: 24, height: 24, borderWidth: 1, borderColor: colors.control, borderRadius: 4, alignItems: 'center', justifyContent: 'center' }, checked: { backgroundColor: colors.accent, borderColor: colors.accent },
  page: { flex: 1, backgroundColor: colors.paper },
  content: { width: '100%', maxWidth: 1240, alignSelf: 'center', padding: 22, paddingTop: 24, paddingBottom: 40 },
  summary: { padding: 20, backgroundColor: colors.tonal, borderRadius: 8, marginTop: 24, marginBottom: 30, gap: 16 },
  summaryNumbers: { flexDirection: 'row', gap: 44 }, stat: { minWidth: 70 }, number: { fontSize: 28, lineHeight: 38, color: colors.ink, fontVariant: ['tabular-nums'] },
  meta: { color: colors.muted, fontSize: 12, lineHeight: 21 }, summaryCopy: { color: colors.muted, fontSize: 12, lineHeight: 21, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 },
  columns: { gap: 30 }, wideColumns: { flexDirection: 'row', gap: 54, alignItems: 'flex-start' }, mainColumn: { flex: 1, minWidth: 0 }, aside: { width: '100%' }, wideAside: { width: 280 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }, sectionTitle: { ...serif(24), flexShrink: 1 },
  empty: { backgroundColor: colors.tonal, padding: 24, borderRadius: 10, gap: 14, marginTop: 20 }, emptyTitle: { ...serif(21) }, emptyCopy: { fontSize: 13, lineHeight: 22, color: colors.muted },
  rosterSection: { paddingVertical: 22, borderBottomWidth: 1, borderBottomColor: colors.line }, taskHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, taskTitle: { ...serif(21), flex: 1, minWidth: 0 }, status: { color: colors.positive, fontSize: 12 }, activeStatus: { color: colors.accent },
  queue: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 18, marginTop: 24, marginBottom: 20 }, queuePerson: { width: '25%', alignItems: 'center', paddingHorizontal: 4 }, avatarFrame: { padding: 4, borderWidth: 1, borderColor: 'transparent', borderRadius: 28 }, currentAvatar: { borderColor: colors.accent }, queueName: { color: colors.ink, fontSize: 12, lineHeight: 20, marginTop: 7, textAlign: 'center' }, queueLabel: { color: colors.muted, fontSize: 11, lineHeight: 19, textAlign: 'center', marginTop: 3 }, currentLabel: { color: colors.accent },
  noteRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' }, note: { color: colors.muted, fontSize: 11, lineHeight: 19, flexShrink: 1 },
  roomPanel: { padding: 22, backgroundColor: colors.tonal, borderRadius: 10 }, roomName: { ...serif(30), marginBottom: 6 }, members: { marginTop: 20 }, memberRow: { flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 58 }, memberName: { flex: 1, color: colors.ink, fontSize: 13, lineHeight: 22 }, role: { fontSize: 11, color: colors.muted, flexShrink: 0 },
  invite: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 14, marginTop: 12, marginBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 10 }, inviteCode: { flex: 1 }, code: { fontSize: 24, lineHeight: 36, letterSpacing: 2, color: colors.ink, fontVariant: ['tabular-nums'] },
  rules: { marginTop: 24 }, rulesTitle: { ...serif(22), marginBottom: 12 }, rulesCopy: { fontSize: 12, lineHeight: 24, color: colors.muted },
  sheetCopy: { color: colors.muted, fontSize: 13, lineHeight: 23, marginBottom: 20 }, label: { fontSize: 13, color: colors.ink, marginBottom: 8 }, input: { color: colors.ink, fontFamily: fonts.body, fontSize: 15, minHeight: 50, borderWidth: 1, borderColor: colors.control, backgroundColor: colors.surface, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 22 }, multiline: { minHeight: 100 }, error: { color: colors.danger, fontSize: 13, lineHeight: 22, marginBottom: 12 },
  editRow: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }, orderIndex: { width: 16, fontSize: 12, color: colors.muted, fontVariant: ['tabular-nums'] }, editPerson: { flex: 1, minWidth: 0 }, editName: { fontSize: 14, color: colors.ink, lineHeight: 22 }, moveButton: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 8 }, disabledMove: { opacity: 0.28 }, pressed: { backgroundColor: colors.tonal }, sheetNote: { fontSize: 12, lineHeight: 23, color: colors.muted, marginTop: 18 },
});
