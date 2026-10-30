export const MESSAGE_KINDS = ['POLL_STARTED', 'POLL_APPROVED', 'POLL_REJECTED', 'POLL_EXPIRED', 'CLEANING_COMPLETED'] as const;
export interface MemberMessage {
  id: string; dormId: string; memberId: string; taskId: string; pollId: string;
  kind: typeof MESSAGE_KINDS[number]; title: string; body: string;
  createdAt: string; readAt: string | null; alert: boolean;
}
export const isMessageId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
export function parseMessage(value: unknown): MemberMessage {
  const r = value as Record<string, unknown> | null;
  if (!r || ![r.id, r.dorm_id, r.member_id, r.task_id, r.poll_id].every(isMessageId)
    || !MESSAGE_KINDS.includes(r.kind as MemberMessage['kind']) || typeof r.title !== 'string' || typeof r.body !== 'string'
    || typeof r.created_at !== 'string' || !Number.isFinite(Date.parse(r.created_at))
    || !(r.read_at === null || typeof r.read_at === 'string' && Number.isFinite(Date.parse(r.read_at))) || typeof r.alert !== 'boolean') throw new Error('Invalid notification response');
  return { id: r.id as string, dormId: r.dorm_id as string, memberId: r.member_id as string, taskId: r.task_id as string, pollId: r.poll_id as string,
    kind: r.kind as MemberMessage['kind'], title: r.title, body: r.body, createdAt: r.created_at, readAt: r.read_at as string | null, alert: r.alert };
}
export function messageArrival(messages: MemberMessage[], seen: string[], initial: boolean) {
  const known = new Set(seen);
  const fresh = messages.filter(m => !known.has(m.id));
  return { alerts: initial ? [] : fresh.filter(m => m.alert && !m.readAt), seen: [...new Set([...messages.map(m => m.id), ...seen])].slice(0, 500) };
}
