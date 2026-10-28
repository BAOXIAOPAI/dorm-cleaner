const test = require('node:test');
const assert = require('node:assert/strict');
const { MockDataProvider } = require('../src/api/mockDataProviderCore.ts');
const { activateIdentity, logoutIdentity } = require('../src/context/sessionLifecycle.ts');

async function setup() {
  let database = null;
  const provider = new MockDataProvider({
    storage: { getItem: async () => database, setItem: async (_key, value) => { database = value; } },
  });
  const previous = await provider.switchDemoMember('dorm-602', 'm-1');
  const state = { identity: previous, saved: previous, warning: false, failSave: false, failClear: false, failRestore: false, failLoadMember: null, events: [] };
  const session = {
    async load(identity) {
      if (state.failLoadMember === identity.member.id) throw new Error('cannot read dorm');
      return provider.getDormDetails(identity.dorm.id);
    },
    apply(details, identity) {
      assert.ok(details.members.some((member) => member.id === identity.member.id));
      state.identity = identity;
      state.events.push(`show:${identity.member.id}`);
    },
    async restore(identity) {
      if (state.failRestore) return null;
      return provider.restoreSession({ dormId: identity.dorm.id, memberId: identity.member.id });
    },
    clear() { state.identity = null; state.events.push('clear UI'); },
    async persist(identity) {
      state.events.push(`save:${identity.member.id}`);
      if (state.failSave) throw new Error('cannot save session');
      state.saved = identity;
    },
    async clearPersisted() {
      state.events.push('clear saved session');
      if (state.failClear) throw new Error('cannot clear session');
      state.saved = null;
    },
    persistenceFailed() { state.warning = true; },
  };
  return { provider, previous, state, session };
}

const dirty = (provider, memberId) => provider.createPoll({ dormId: 'dorm-602', taskId: 'task-toilet', initiatorId: memberId });

test('session save failure keeps the new visible identity usable and removes the stale saved identity', async () => {
  const { provider, previous, state, session } = await setup();
  const next = await provider.switchDemoMember('dorm-602', 'm-2');
  state.failSave = true;
  await activateIdentity(session, next, previous);
  assert.equal(state.identity.member.id, 'm-2');
  assert.equal(state.saved, null);
  assert.equal(state.warning, true);
  assert.equal((await dirty(provider, state.identity.member.id)).initiatorId, 'm-2');
});

test('the new identity is shown before a pending session save, even if clearing the stale cache also fails', async () => {
  const { provider, previous, state, session } = await setup();
  const next = await provider.switchDemoMember('dorm-602', 'm-2');
  let started, release;
  const saving = new Promise((resolve) => { started = resolve; });
  const wait = new Promise((resolve) => { release = resolve; });
  session.persist = async () => { started(); await wait; throw new Error('disk unavailable'); };
  state.failClear = true;
  const activation = activateIdentity(session, next, previous);
  await saving;
  assert.equal(state.identity.member.id, 'm-2');
  release();
  await activation;
  assert.equal(state.warning, true);
  assert.equal((await dirty(provider, state.identity.member.id)).initiatorId, 'm-2');
});

test('failed dorm loading restores the previous provider identity and its visible actor', async () => {
  const { provider, previous, state, session } = await setup();
  const next = await provider.switchDemoMember('dorm-602', 'm-2');
  state.failLoadMember = 'm-2';
  await assert.rejects(activateIdentity(session, next, previous), /cannot read dorm/);
  assert.equal(state.identity.member.id, 'm-1');
  assert.equal(state.saved.member.id, 'm-1');
  assert.equal((await dirty(provider, state.identity.member.id)).initiatorId, 'm-1');
});

test('failed activation clears the UI if the previous provider identity cannot be verified', async () => {
  const { provider, previous, state, session } = await setup();
  const next = await provider.switchDemoMember('dorm-602', 'm-2');
  state.failLoadMember = 'm-2';
  state.failRestore = true;
  await assert.rejects(activateIdentity(session, next, previous), /cannot read dorm/);
  assert.equal(state.identity, null);
});

test('a session cache removal error leaves provider and visible identity untouched during logout', async () => {
  const { provider, previous, state, session } = await setup();
  state.failClear = true;
  let called = false;
  await assert.rejects(logoutIdentity(session, previous, async () => { called = true; await provider.logout(); }), /cannot clear session/);
  assert.equal(called, false);
  assert.equal(state.identity.member.id, 'm-1');
  assert.equal(state.saved.member.id, 'm-1');
  assert.equal((await dirty(provider, state.identity.member.id)).initiatorId, 'm-1');
});

test('logout failure after provider sign-out restores and saves the previous verified identity', async () => {
  const { provider, previous, state, session } = await setup();
  await assert.rejects(logoutIdentity(session, previous, async () => {
    await provider.logout();
    throw new Error('sign-out failed after changing session');
  }), /sign-out failed/);
  assert.equal(state.identity.member.id, 'm-1');
  assert.equal(state.saved.member.id, 'm-1');
  assert.equal((await dirty(provider, state.identity.member.id)).initiatorId, 'm-1');
});

test('logout failure clears the UI when the old identity is no longer recoverable', async () => {
  const { provider, previous, state, session } = await setup();
  state.failRestore = true;
  await assert.rejects(logoutIdentity(session, previous, async () => {
    await provider.logout();
    throw new Error('sign-out failed after changing session');
  }), /sign-out failed/);
  assert.equal(state.identity, null);
  assert.equal(state.saved, null);
});

test('successful logout removes the cache before signing out and then clears the UI', async () => {
  const { provider, previous, state, session } = await setup();
  await logoutIdentity(session, previous, async () => {
    state.events.push('provider sign-out');
    await provider.logout();
  });
  assert.deepEqual(state.events, ['clear saved session', 'provider sign-out', 'clear UI']);
  assert.equal(state.identity, null);
  assert.equal(state.saved, null);
  await assert.rejects(provider.getDormDetails('dorm-602'), /当前登录身份/);
});
