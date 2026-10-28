const test = require('node:test');
const assert = require('node:assert/strict');

// Stub only the native client boundary; execute the real provider subscription code.
let client;
require.cache[require.resolve('../src/api/supabaseClient.ts')] = {
  exports: { getSupabaseClient: () => client },
  loaded: true,
};
const { SupabaseDataProvider } = require('../src/api/supabaseDataProvider.ts');

function subscribe() {
  const dataCallbacks = [];
  const removed = [];
  let statusCallback;
  const channel = {
    on(_type, _filter, callback) { dataCallbacks.push(callback); return channel; },
    subscribe(callback) { statusCallback = callback; return channel; },
  };
  client = {
    channel() { return channel; },
    async removeChannel(value) { removed.push(value); },
  };
  let refreshes = 0;
  const unsubscribe = new SupabaseDataProvider().subscribeToChanges('test-dorm', () => refreshes++);
  return { dataCallbacks, status: (value) => statusCallback(value), removed, channel, unsubscribe,
    refreshes: () => refreshes };
}

test('initial subscription and reconnection refresh the dorm even without a change event', () => {
  const subscription = subscribe();
  assert.equal(subscription.refreshes(), 0);
  subscription.status('SUBSCRIBED');
  assert.equal(subscription.refreshes(), 1);
  subscription.status('CHANNEL_ERROR');
  subscription.status('TIMED_OUT');
  assert.equal(subscription.refreshes(), 1);
  subscription.status('SUBSCRIBED');
  assert.equal(subscription.refreshes(), 2);
  subscription.dataCallbacks[0]({});
  assert.equal(subscription.refreshes(), 3);
  subscription.unsubscribe();
});

test('unsubscribing removes the channel and ignores late data and reconnection callbacks', () => {
  const subscription = subscribe();
  subscription.status('SUBSCRIBED');
  subscription.unsubscribe();
  subscription.unsubscribe();
  assert.deepEqual(subscription.removed, [subscription.channel]);
  for (const callback of subscription.dataCallbacks) callback({});
  subscription.status('SUBSCRIBED');
  assert.equal(subscription.refreshes(), 1);
});
