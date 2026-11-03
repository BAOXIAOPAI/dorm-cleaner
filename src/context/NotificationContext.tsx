import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useDorm } from './DormContext';
import { getSupabaseClient } from '../api/supabaseClient';
import { markMessageRead, readMessage, readMessages } from '../api/notificationClient';
import { isMessageId, MemberMessage, messageArrival } from '../utils/messageCore';
import { bindDiagnosticRecorder } from '../utils/diagnostics';
import { APP_CONFIG } from '../config';
import { getBusinessProvider } from '../api/businessClient';
interface NotificationState {
  items: MemberMessage[]; unread: number; loading: boolean; error: boolean; banner: MemberMessage | null;
  refresh: () => Promise<void>; markRead: (message: MemberMessage) => Promise<void>;
  resolve: (id: string) => Promise<MemberMessage | null>; dismissBanner: () => void;
}
const Context = createContext<NotificationState | null>(null);
export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { currentDorm, currentMember, isMockMode } = useDorm();
  const [items, setItems] = useState<MemberMessage[]>([]), [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false), [error, setError] = useState(false), [banner, setBanner] = useState<MemberMessage | null>(null);
  const requestRef = useRef<() => Promise<void>>(async () => {});
  const identity = useRef({ dorm: '', member: '', generation: 0 });
  useEffect(() => {
    const generation = ++identity.current.generation;
    const dormId = currentDorm?.id || '', memberId = currentMember?.id || '';
    identity.current = { dorm: dormId, member: memberId, generation };
    setItems([]); setUnread(0); setBanner(null); setError(false); setLoading(false);
    if (!dormId || !memberId || isMockMode) { requestRef.current = async () => {}; return; }
    const record = bindDiagnosticRecorder();
    let active = true, initial = true, seen: string[] = [], storageReady = false, storageWritable = true, running = false, queued = false;
    const key = `@susu_message_seen_v1:${APP_CONFIG.CVM_TEST ? 'cvm-test:' : APP_CONFIG.CLOUDBASE_BUSINESS ? `cloudbase:${APP_CONFIG.CLOUDBASE_ENV_ID}:` : ''}${dormId}:${memberId}`;
    const valid = () => active && identity.current.generation === generation;
    const refresh = async (snapshotOnly = false, force = false) => {
      if (!valid()) return;
      if (running) { if (!snapshotOnly) queued = true; return; }
      running = true; setLoading(true);
      try {
        if (!storageReady) {
          try { const raw = await AsyncStorage.getItem(key); const value: unknown = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(value) || value.length > 500 || !value.every(isMessageId)) throw new Error('Invalid message cache');
            seen = value;
          } catch (e) { storageWritable = false; void record('storage', e); }
          storageReady = true;
        }
        const result = await readMessages(dormId, memberId, { snapshotOnly, force });
        if (!valid()) return;
        const arrival = messageArrival(result.items, seen, initial);
        seen = arrival.seen; initial = false;
        setItems(result.items); setUnread(result.unread); setError(false);
        if (AppState.currentState === 'active' && arrival.alerts.length) setBanner(arrival.alerts[0]);
        if (storageWritable) { try { await AsyncStorage.setItem(key, JSON.stringify(seen)); } catch (e) { void record('storage', e); } }
      } catch (e) { void record('notification', e); if (valid()) setError(true); }
      finally { running = false; if (valid()) { setLoading(false); if (queued) { queued = false; void refresh(false, true); } } }
    };
    requestRef.current = () => refresh(false, true);
    const c = (APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST) ? null : getSupabaseClient();
    const subscription = c?.channel(`messages-${memberId}-${generation}`).on('postgres_changes', {
      event: '*', schema: 'public', table: 'member_notifications', filter: `member_id=eq.${memberId}`,
    }, () => { void refresh(); }).subscribe(status => { if (status === 'SUBSCRIBED') void refresh(); });
    // CloudBase messages arrive in the dorm's single sync response. Its timer
    // and foreground listener own the network request; do not create a second poller.
    const merged = (APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST) ? getBusinessProvider().subscribeToChanges(dormId, () => { void refresh(true); }) : undefined;
    const foreground = (APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST) ? undefined : AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    const timer = (APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST) ? undefined : setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 30000);
    void refresh();
    return () => { active = false; if (timer) clearInterval(timer); foreground?.remove(); merged?.(); if (subscription) void c?.removeChannel(subscription); };
  }, [currentDorm?.id, currentMember?.id, isMockMode]);
  const refresh = useCallback(async () => { await requestRef.current(); }, []);
  const markRead = useCallback(async (message: MemberMessage) => {
    const before = identity.current;
    if (message.dormId !== before.dorm || message.memberId !== before.member) return;
    await markMessageRead(message.id);
    if (before.generation !== identity.current.generation) return;
    setItems(current => current.map(m => m.id === message.id ? { ...m, readAt: m.readAt || new Date().toISOString() } : m));
    await requestRef.current();
  }, []);
  const resolve = useCallback(async (id: string) => {
    const before = identity.current;
    if (!before.dorm || !before.member) return null;
    const message = await readMessage(id, before.dorm, before.member);
    return before.generation === identity.current.generation ? message : null;
  }, []);
  return <Context.Provider value={{ items, unread, loading, error, banner, refresh, markRead, resolve, dismissBanner: () => setBanner(null) }}>{children}</Context.Provider>;
}
export function useNotifications() { const c = useContext(Context); if (!c) throw new Error('NotificationProvider is missing'); return c; }
