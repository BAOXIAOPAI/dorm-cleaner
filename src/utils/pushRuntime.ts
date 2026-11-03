import AsyncStorage from '@react-native-async-storage/async-storage';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { getSupabaseClient } from '../api/supabaseClient';
import { APP_CONFIG } from '../config';
import { isPushUuid, parsePushEvent, PushBindingQueue, PushEvent, PushIdentity, validRegistrationId } from './pushCore';

export const PUSH_ACTION_CHANNEL = 'susu_actions';
export const PUSH_RESULT_CHANNEL = 'susu_results';
const INSTALLATION_KEY = `@susu_push_installation_v1${APP_CONFIG.CVM_TEST ? ':cvm-test' : APP_CONFIG.CLOUDBASE_BUSINESS ? `:cloudbase:${APP_CONFIG.CLOUDBASE_ENV_ID}` : ''}`;
const CONSENT_KEY = '@susu_push_consent_v1';
export type PushStatus = 'unconfigured' | 'unsupported' | 'consent_required' | 'permission_denied' | 'registering' | 'ready' | 'error' | 'stopped';
type NativePush = {
  setLoggerEnable(enabled: boolean): void; init(options: object): void;
  setCollectControl(options: object): void; stopCrashHandler(): void;
  setBackgroundEnable(enabled: boolean): void; stopPush(): void; resumePush(): void; clearAllNotifications(): void;
  getRegistrationID(callback: (result: { registerID: string }) => void): void;
  addConnectEventListener(callback: (result: { connectEnable: boolean }) => void): void;
  addNotificationListener(callback: (result: unknown) => void): void;
  removeListener(callback: Function): void;
};
type NativeCore = { setAuth(enabled: boolean): void; enableAutoWakeup(enabled: boolean): void };
const appKey = process.env.EXPO_PUBLIC_JPUSH_APP_KEY || '';
const channel = process.env.EXPO_PUBLIC_JPUSH_CHANNEL || 'susu-preview';
const binding = new PushBindingQueue();
const eventListeners = new Set<(event: PushEvent) => void>();
const statusListeners = new Set<(value: PushStatus) => void>();
const seen = new Set<string>();
let status: PushStatus = 'stopped';
let sdk: { push: NativePush; core: NativeCore } | null = null;
let installation: Promise<string> | null = null;
let detach: (() => void) | null = null;

export function isRemotePushConfigured(): boolean { return !APP_CONFIG.CVM_TEST && /^[a-f0-9]{24}$/i.test(appKey); }
export const getRemotePushStatus = (): PushStatus => status;
function setStatus(next: PushStatus) {
  status = next;
  for (const callback of statusListeners) callback(next);
}
export function subscribePushStatus(callback: (value: PushStatus) => void): () => void {
  statusListeners.add(callback); return () => statusListeners.delete(callback);
}
export function subscribePushEvents(callback: (event: PushEvent) => void): () => void {
  eventListeners.add(callback); return () => eventListeners.delete(callback);
}
export async function hasPushConsent(): Promise<boolean> { return (await AsyncStorage.getItem(CONSENT_KEY)) === 'true'; }
async function installationId(): Promise<string> {
  if (!installation) installation = (async () => {
    const existing = await AsyncStorage.getItem(INSTALLATION_KEY);
    if (isPushUuid(existing)) return existing;
    if (existing !== null) throw new Error('PUSH_INSTALLATION_STORAGE_INVALID');
    const created = Crypto.randomUUID();
    await AsyncStorage.setItem(INSTALLATION_KEY, created); return created;
  })().catch(error => { installation = null; throw error; });
  return installation;
}
function nativeSdk() {
  if (sdk) return sdk;
  if (Platform.OS !== 'android' || !NativeModules.JPushModule || !NativeModules.JCoreModule) return null;
  const p = require('jpush-react-native'); const c = require('jcore-react-native');
  sdk = { push: p.default || p, core: c.default || c }; return sdk;
}
export async function setupRemotePushChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(PUSH_ACTION_CHANNEL, { name: '投票与待办', importance: Notifications.AndroidImportance.HIGH, sound: 'default', enableVibrate: true });
  await Notifications.setNotificationChannelAsync(PUSH_RESULT_CHANNEL, { name: '结果与完成', importance: Notifications.AndroidImportance.DEFAULT, sound: null, enableVibrate: false });
}
function onNotification(value: unknown) {
  const parsed = parsePushEvent(value); const identity = binding.active();
  if (!parsed || !identity || parsed.dormId !== identity.dormId) return;
  if (parsed.type === 'opened') NativeModules.SusuPushOpenModule?.acknowledgeOpen(parsed.notificationId);
  const key = `${identity.memberId}:${parsed.type}:${parsed.notificationId}`;
  if (seen.has(key)) return;
  seen.add(key); if (seen.size > 200) seen.delete(seen.values().next().value!);
  for (const callback of eventListeners) callback(parsed);
}
async function rpc(name: string, args: Record<string, unknown>) {
  if ((APP_CONFIG.CLOUDBASE_BUSINESS || APP_CONFIG.CVM_TEST)) {
    const { getBusinessProvider } = await import('../api/businessClient');
    if (name !== 'register_push_installation' && name !== 'unregister_push_installation') throw new Error('PUSH_CLOUD_UNAVAILABLE');
    return getBusinessProvider().callAuxiliary(name, args);
  }
  const client = getSupabaseClient();
  if (!client) throw new Error('PUSH_CLOUD_UNAVAILABLE');
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const result = await client.rpc(name, args).abortSignal(controller.signal);
    if (result.error) throw new Error('PUSH_DEVICE_SYNC_FAILED');
    return result.data;
  } finally { clearTimeout(timer); }
}

// Call on login/foreground. It never requests consent or system permission by itself.
export async function startRemotePushSession(identity: PushIdentity): Promise<PushStatus> {
  const generation = binding.activate(identity);
  detach?.(); detach = null; seen.clear();
  if (!isRemotePushConfigured()) { setStatus('unconfigured'); return status; }
  const native = nativeSdk();
  if (!native) { setStatus('unsupported'); return status; }
  try {
    const consent = await hasPushConsent();
    if (!binding.current(generation)) return status;
    if (!consent) { setStatus('consent_required'); return status; }
    const permission = await Notifications.getPermissionsAsync();
    if (!binding.current(generation)) return status;
    if (permission.status !== 'granted') { native.push.stopPush(); setStatus('permission_denied'); return status; }
    if (!binding.current(generation)) return status;
    await setupRemotePushChannels();
    const id = await installationId();
    if (!binding.current(generation)) return status;
    setStatus('registering');
    let lastRegistered = '';
    const register = () => {
      native.push.getRegistrationID(result => {
        if (!binding.current(generation) || !validRegistrationId(result?.registerID) || result.registerID === lastRegistered) return;
        const registrationId = result.registerID;
        void binding.enqueue(generation, async () => {
          if (lastRegistered === registrationId) return;
          await rpc('register_push_installation', { p_dorm_id: identity.dormId, p_member_id: identity.memberId,
            p_installation_id: id, p_registration_id: registrationId, p_app_version: Constants.nativeAppVersion || Constants.expoConfig?.version || 'unknown' });
          if (binding.current(generation)) { lastRegistered = registrationId; setStatus('ready'); }
        }).catch(() => { if (binding.current(generation)) setStatus('error'); });
      });
    };
    const onConnect = (event: { connectEnable: boolean }) => { if (event.connectEnable && binding.current(generation)) register(); };
    native.push.addNotificationListener(onNotification); native.push.addConnectEventListener(onConnect);
    const openSubscription = DeviceEventEmitter?.addListener('SusuPushOpen', onNotification);
    detach = () => { native.push.removeListener(onNotification); native.push.removeListener(onConnect); openSubscription?.remove(); };
    native.push.setLoggerEnable(false);
    native.core.enableAutoWakeup(false);
    native.core.setAuth(true);
    native.push.setCollectControl({ cell: false, bssid: false, ssid: false, imei: false, imsi: false, mac: false, wifi: false });
    // The Android bridge maps this to setKeepLongConnInBackground. Disconnecting
    // here would suppress background delivery on phones without a vendor route.
    // This runs only after explicit consent and system notification permission.
    native.push.stopCrashHandler(); native.push.setBackgroundEnable(true);
    native.push.init({ appKey, channel, production: true }); native.push.resumePush(); register();
    // Upstream emits immediately when ReactContext exists, which can precede JS/identity readiness.
    // The native buffer only returns a pointer for this verified dorm; the UI re-fetches it under RLS.
    NativeModules.SusuPushOpenModule?.consumePendingOpen(identity.dormId, (value: unknown) => {
      if (binding.current(generation) && value) onNotification(value);
    });
  } catch { if (binding.current(generation)) setStatus('error'); }
  return status;
}

// Invoke only after the user accepts the SDK disclosure and taps an explicit enable control.
export async function enableRemotePush(identity: PushIdentity): Promise<PushStatus> {
  if (!isRemotePushConfigured()) { setStatus('unconfigured'); return status; }
  if (!nativeSdk()) { setStatus('unsupported'); return status; }
  const generation = binding.activate(identity);
  await AsyncStorage.setItem(CONSENT_KEY, 'true');
  if (!binding.current(generation)) return status;
  await setupRemotePushChannels();
  if (!binding.current(generation)) return status;
  const permission = await Notifications.requestPermissionsAsync();
  if (!binding.current(generation)) return status;
  if (permission.status !== 'granted') { setStatus('permission_denied'); return status; }
  return startRemotePushSession(identity);
}

// Await before provider.signOut/identity replacement while the old auth session is still available.
// Unregister failure is explicit, but the native SDK is stopped immediately even while offline.
export async function stopRemotePushSession(revokeConsent = false): Promise<void> {
  binding.activate(null); detach?.(); detach = null; seen.clear();
  NativeModules.SusuPushOpenModule?.clearPendingOpen();
  if (sdk) { sdk.push.stopPush(); sdk.push.clearAllNotifications(); sdk.core.setAuth(false); }
  setStatus('stopped');
  if (revokeConsent) await AsyncStorage.removeItem(CONSENT_KEY);
  const existing = await AsyncStorage.getItem(INSTALLATION_KEY);
  if (!isPushUuid(existing)) return;
  await binding.cleanup(async () => { await rpc('unregister_push_installation', { p_installation_id: existing }); });
}
