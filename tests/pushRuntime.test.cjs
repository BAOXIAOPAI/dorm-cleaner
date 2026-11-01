const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const identity = { dormId: '00000000-0000-4000-8000-000000000001', memberId: '00000000-0000-4000-8000-000000000002' };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const settle = () => new Promise(resolve => setImmediate(resolve));

async function withRuntime(run) {
  const load = Module._load;
  const key = process.env.EXPO_PUBLIC_JPUSH_APP_KEY;
  process.env.EXPO_PUBLIC_JPUSH_APP_KEY = 'a'.repeat(24);
  const values = new Map([['@susu_push_consent_v1', 'true']]);
  const events = []; const calls = [];
  const controls = {
    getPermission: async () => ({ status: 'granted' }),
    requestPermission: async () => ({ status: 'granted' }),
    read: async name => values.get(name) ?? null,
    pendingOpen: (_dorm, callback) => callback(null),
    onInit: () => {},
    activityOpen: null,
  };
  const push = new Proxy({}, { get: (_, name) => name === 'default' ? undefined : (...args) => {
    calls.push(name);
    if (name === 'setBackgroundEnable') calls.push(`background:${args[0]}`);
    if (name === 'addNotificationListener') events.push(args[0]);
    if (name === 'getRegistrationID') args[0]({ registerID: '' });
    if (name === 'init') controls.onInit();
  } });
  const core = { setAuth: value => calls.push(`auth:${value}`), enableAutoWakeup: () => {} };
  Module._load = function (name, parent, main) {
    if (parent?.filename.endsWith('/src/utils/pushRuntime.ts')) {
      if (name === '@react-native-async-storage/async-storage') return {
        getItem: name => controls.read(name), setItem: async (name, value) => values.set(name, value), removeItem: async name => values.delete(name),
      };
      if (name === 'react-native') return { Platform: { OS: 'android' }, DeviceEventEmitter: { addListener: (name, callback) => {
        assert.equal(name, 'SusuPushOpen'); controls.activityOpen = callback;
        return { remove: () => { controls.activityOpen = null; } };
      } }, NativeModules: { JPushModule: {}, JCoreModule: {}, SusuPushOpenModule: {
        consumePendingOpen: (dorm, callback) => controls.pendingOpen(dorm, callback),
        acknowledgeOpen: id => calls.push(`ack:${id}`), clearPendingOpen: () => calls.push('clear-pending'),
      } } };
      if (name === 'expo-crypto') return { randomUUID: () => '00000000-0000-4000-8000-000000000003' };
      if (name === 'expo-constants') return { nativeAppVersion: '0.3.4' };
      if (name === 'expo-notifications') return {
        AndroidImportance: { HIGH: 4, DEFAULT: 3 }, setNotificationChannelAsync: async () => {},
        getPermissionsAsync: () => controls.getPermission(), requestPermissionsAsync: () => controls.requestPermission(),
      };
      if (name === '../api/supabaseClient') return { getSupabaseClient: () => ({ rpc: () => ({ abortSignal: async () => ({ data: null, error: null }) }) }) };
      // These vendor lifecycle tests run independently of the selected APK backend.
      if (name === '../config') return { APP_CONFIG: { CLOUDBASE_BUSINESS: false } };
      if (name === 'jpush-react-native') return push;
      if (name === 'jcore-react-native') return core;
    }
    return load.call(this, name, parent, main);
  };
  const path = require.resolve('../src/utils/pushRuntime.ts'); delete require.cache[path];
  try { await run(require(path), controls, calls, events); }
  finally { Module._load = load; delete require.cache[path]; if (key === undefined) delete process.env.EXPO_PUBLIC_JPUSH_APP_KEY; else process.env.EXPO_PUBLIC_JPUSH_APP_KEY = key; }
}

test('a permission dialog completed after logout cannot revive the old push identity', async () => withRuntime(async (runtime, control, calls) => {
  const result = deferred(); control.requestPermission = () => result.promise;
  const enabling = runtime.enableRemotePush(identity); await settle();
  await runtime.stopRemotePushSession(true);
  result.resolve({ status: 'granted' }); await enabling;
  assert.equal(runtime.getRemotePushStatus(), 'stopped');
  assert.ok(!calls.includes('init')); assert.ok(!calls.includes('auth:true'));
}));

test('an obsolete denied permission read cannot stop a newer enabled session', async () => withRuntime(async (runtime, control, calls) => {
  const result = deferred(); control.getPermission = () => result.promise;
  const obsolete = runtime.startRemotePushSession(identity); await settle();
  control.getPermission = async () => ({ status: 'granted' });
  await runtime.startRemotePushSession({ ...identity, memberId: '00000000-0000-4000-8000-000000000004' });
  const stoppedBefore = calls.filter(name => name === 'stopPush').length;
  result.resolve({ status: 'denied' }); await obsolete;
  assert.equal(runtime.getRemotePushStatus(), 'registering');
  assert.equal(calls.filter(name => name === 'stopPush').length, stoppedBefore);
}));

test('a consent read returning after logout does not alter status or initialize SDK', async () => withRuntime(async (runtime, control, calls) => {
  const result = deferred(); control.read = name => name === '@susu_push_consent_v1' ? result.promise : Promise.resolve(null);
  const restoring = runtime.startRemotePushSession(identity); await settle();
  await runtime.stopRemotePushSession(); result.resolve('true'); await restoring;
  assert.equal(runtime.getRemotePushStatus(), 'stopped'); assert.ok(!calls.includes('init'));
}));

test('background delivery stays connected only after consent and permission, and logout stops push', async () => withRuntime(async (runtime, control, calls) => {
  control.read = async () => null;
  await runtime.startRemotePushSession(identity);
  assert.equal(runtime.getRemotePushStatus(), 'consent_required');
  assert.ok(!calls.includes('setBackgroundEnable'));
  assert.ok(!calls.includes('init'));
  control.read = async name => name === '@susu_push_consent_v1' ? 'true' : null;
  control.getPermission = async () => ({ status: 'denied' });
  await runtime.startRemotePushSession(identity);
  assert.ok(!calls.includes('setBackgroundEnable'));
  assert.ok(!calls.includes('init'));
  control.getPermission = async () => ({ status: 'granted' });
  await runtime.startRemotePushSession(identity);
  assert.ok(calls.includes('background:true'));
  assert.ok(!calls.includes('background:false'));
  assert.ok(calls.indexOf('background:true') < calls.indexOf('init'));
  await runtime.stopRemotePushSession(true);
  assert.equal(runtime.getRemotePushStatus(), 'stopped');
  assert.ok(calls.lastIndexOf('stopPush') > calls.indexOf('init'));
  assert.equal(calls.at(-1), 'auth:false');
}));

test('a native buffered click is replayed once and resolved only within the verified dorm', async () => withRuntime(async (runtime, control, calls, listeners) => {
  const value = { notificationEventType: 'notificationOpened', extras: { notification_id: identity.memberId, dorm_id: identity.dormId } };
  const received = []; runtime.subscribePushEvents(event => received.push(event));
  control.onInit = () => listeners.at(-1)(value); // Upstream may replay its own cold-start cache too.
  control.pendingOpen = (dorm, callback) => { assert.equal(dorm, identity.dormId); callback(value); };
  await runtime.startRemotePushSession(identity);
  assert.equal(received.length, 1); assert.equal(received[0].type, 'opened');
  assert.ok(calls.includes(`ack:${identity.memberId}`));
  listeners.at(-1)({ ...value, extras: { ...value.extras, dorm_id: '00000000-0000-4000-8000-000000000099' } });
  assert.equal(received.length, 1);
}));

test('warm vendor Activity clicks use the same validated message path and detach on logout', async () => withRuntime(async (runtime, control) => {
  const received = []; runtime.subscribePushEvents(event => received.push(event));
  await runtime.startRemotePushSession(identity);
  const event = { notificationEventType: 'notificationOpened', extras: { notification_id: identity.memberId, dorm_id: identity.dormId } };
  control.activityOpen(event); control.activityOpen(event);
  assert.equal(received.length, 1); assert.equal(received[0].notificationId, identity.memberId);
  control.activityOpen({ ...event, extras: { notification_id: 'bad-id', dorm_id: identity.dormId } });
  assert.equal(received.length, 1);
  await runtime.stopRemotePushSession(); assert.equal(control.activityOpen, null);
}));
