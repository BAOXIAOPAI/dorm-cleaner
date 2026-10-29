import React, { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { Task } from '../types';
import { useDorm } from '../context/DormContext';
import { useFeedback } from './FeedbackProvider';
import { Avatar, Button, Sheet, Text, ui } from '../ui';
import { colors as c } from '../ui/theme';

export const PollModal: React.FC<{ visible: boolean; task: Task | null; onClose: () => void }> = ({ visible, task, onClose }) => {
  const { currentMember, members, castVote, leaderResolvePoll } = useDorm();
  const { notify, confirm } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const poll = task?.activePoll;
  if (!task || !poll) return null;
  const eligibleIds = poll.eligibleMemberIds || members.map(member => member.id);
  const eligible = eligibleIds.includes(currentMember?.id || '');
  const myVote = poll.votes.find(vote => vote.memberId === currentMember?.id);
  const leader = currentMember?.role === 'LEADER';
  const threshold = poll.threshold || Math.ceil(eligibleIds.length / 2);
  const cast = async (decision: 'AGREE' | 'DISAGREE') => {
    if (lock.current) return; lock.current = true; setBusy(true); setError('');
    try { await castVote(poll.id, decision); }
    catch (err) { setError(err instanceof Error ? err.message : '投票失败，请重试。'); }
    finally { lock.current = false; setBusy(false); }
  };
  const resolve = async (approve: boolean) => {
    if (lock.current) return; lock.current = true; setBusy(true);
    try {
      if (!await confirm(approve ? '确认需要打扫？' : '关闭本轮投票？', approve ? `通过后由 ${poll.targetMemberName} 负责本轮。` : '关闭后恢复整洁，不推进轮值；室友可以重新发起。', approve ? '直接通过' : '关闭投票')) return;
      await leaderResolvePoll(poll.id, approve); onClose();
    } catch (err) { notify('操作失败', err instanceof Error ? err.message : '请重试'); }
    finally { lock.current = false; setBusy(false); }
  };
  const hours = poll.expiresAt ? Math.max(0, Math.ceil((new Date(poll.expiresAt).getTime() - Date.now()) / 3600000)) : null;
  return <Sheet visible={visible} title={`${task.title}的清洁投票`} onClose={() => { if (!busy) onClose(); }} footer={eligible ? <View style={s.buttons}><Button label="暂时不用" variant="secondary" disabled={busy} onPress={() => cast('DISAGREE')} style={[s.voteButton, myVote?.decision === 'DISAGREE' && s.selected]} /><Button label="需要打扫" disabled={busy} loading={busy} icon={<Check size={17} color="#FFF" />} onPress={() => cast('AGREE')} style={[s.voteButton, myVote?.decision === 'AGREE' && s.selected]} /></View> : undefined}>
    <Text style={ui.meta}>{poll.initiatorName} 发起{hours !== null ? ` · 还剩约 ${hours} 小时` : ''}</Text><Text style={{ fontSize: 14, lineHeight: 24, marginTop: 14 }}>{poll.reason}</Text>
    <View style={s.meter} accessibilityRole="progressbar" accessibilityLabel="赞成票" accessibilityValue={{ min: 0, max: threshold, now: poll.agreeCount }}><View style={s.meterLabels}><Text style={ui.meta}>{poll.agreeCount} 人认为需要打扫</Text><Text style={ui.meta}>{threshold} 票即通过</Text></View><View style={s.track}><View style={[s.fill, { width: `${Math.min(1, poll.agreeCount / Math.max(1, threshold)) * 100}%` }]} /></View></View>
    {eligibleIds.map(id => { const member = members.find(item => item.id === id); const decision = poll.votes.find(vote => vote.memberId === id)?.decision; return <View key={id} style={s.member}><Avatar name={member?.name || poll.votes.find(vote => vote.memberId === id)?.memberName || '室友'} color={member?.avatarColor} /><Text style={{ flex: 1, fontSize: 14 }}>{member?.name || '本轮室友'}{member?.role === 'LEADER' ? ' · 舍长' : ''}</Text><Text style={{ fontSize: 12, color: decision === 'AGREE' ? c.positive : c.muted }}>{decision === 'AGREE' ? '需要打扫' : decision ? '暂时不用' : '还没投票'}</Text></View>; })}
    <Text style={[ui.meta, { marginTop: 20 }]}>通过后由 {poll.targetMemberName} 打扫。{eligible ? myVote ? '你已投票，可以修改选择。' : '说说你的看法吧。' : '你在本轮发起后加入，从下一轮参与。'}</Text>
    <Text style={[ui.meta, { marginTop: 8 }]}>半数赞成或舍长同意即可通过；24 小时未通过则结束，不推进轮值。</Text>
    {Boolean(error) && <Text accessibilityLiveRegion="polite" style={{ color: c.danger, marginTop: 16, fontSize: 13, lineHeight: 22 }}>{error}</Text>}
    {leader && <View style={{ marginTop: 20, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 12 }}><Text style={ui.meta}>舍长操作</Text><View style={s.buttons}><Button label="直接通过" variant="text" disabled={busy} onPress={() => resolve(true)} /><Button label="关闭本轮投票" variant="text" disabled={busy} onPress={() => resolve(false)} /></View></View>}
  </Sheet>;
};
const s = StyleSheet.create({
  buttons: { flexDirection: 'row', gap: 12 }, voteButton: { flex: 1 }, selected: { borderWidth: 2, borderColor: c.ink },
  meter: { marginTop: 24, marginBottom: 20 }, meterLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 }, track: { height: 4, backgroundColor: c.line, marginTop: 10, borderRadius: 2 }, fill: { height: '100%', backgroundColor: c.accent, borderRadius: 2 },
  member: { flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 64, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: c.line },
});
