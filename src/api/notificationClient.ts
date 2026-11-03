import { getSupabaseClient } from './supabaseClient';
import { isMessageId, parseMessage } from '../utils/messageCore';
import { APP_CONFIG } from '../config';
import { getBusinessProvider } from './businessClient';
const columns = 'id,dorm_id,member_id,kind,task_id,poll_id,title,body,created_at,read_at,alert';
const client = () => { const c = getSupabaseClient(); if (!c) throw new Error('Cloud notifications unavailable'); return c; };
export async function readMessages(dormId: string, memberId: string, options?: { snapshotOnly?: boolean; force?: boolean }) {
  if ((APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST)) return getBusinessProvider().readMessages(dormId, memberId, options);
  const c = client();
  const [list, unread] = await Promise.all([
    c.from('member_notifications').select(columns).eq('dorm_id', dormId).eq('member_id', memberId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(50),
    c.from('member_notifications').select('id', { count: 'exact', head: true }).eq('dorm_id', dormId).eq('member_id', memberId).is('read_at', null),
  ]);
  if (list.error) throw list.error; if (unread.error) throw unread.error;
  return { items: (list.data || []).map(parseMessage), unread: unread.count || 0 };
}
export async function readMessage(id: string, dormId: string, memberId: string) {
  if ((APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST)) return getBusinessProvider().readMessage(id, dormId, memberId);
  if (!isMessageId(id)) return null;
  const r = await client().from('member_notifications').select(columns).eq('id', id).eq('dorm_id', dormId).eq('member_id', memberId).maybeSingle();
  if (r.error) throw r.error;
  return r.data ? parseMessage(r.data) : null;
}
export async function markMessageRead(id: string) {
  if ((APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST)) return getBusinessProvider().markMessageRead(id);
  const r = await client().rpc('mark_notification_read', { p_notification_id: id });
  if (r.error) throw r.error;
}
