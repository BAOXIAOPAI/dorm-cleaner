const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePushEvent, PushBindingQueue, validRegistrationId } = require('../src/utils/pushCore.ts');
const id = '00000000-0000-4000-8000-000000000001';
const dorm = '00000000-0000-4000-8000-000000000002';
test('push extras only expose validated IDs and support SDK JSON extras', () => {
  const value = { notificationEventType: 'notificationOpened', messageID: 'transport-id', title: 'private', extras: JSON.stringify({ notification_id:id, dorm_id:dorm, task_id:'bad', pin:'1234' }) };
  assert.deepEqual(parsePushEvent(value), { type:'opened', notificationId:id, dormId:dorm });
  for (const extras of ['{bad', [], { notification_id:'transport-id', dorm_id:dorm }, { notification_id:id, dorm_id:'foreign' }]) assert.equal(parsePushEvent({...value,extras}),null);
  assert.equal(validRegistrationId('RID_123456789'),true);
  assert.equal(validRegistrationId('rid\nunsafe'),false);
});
test('identity switch drops queued old work and serializes unregister behind an active bind', async () => {
  const q = new PushBindingQueue(); const history=[]; let release;
  const generation=q.activate({dormId:dorm,memberId:id});
  const first=q.enqueue(generation,async()=>{history.push('bind-start');await new Promise(r=>release=r);history.push('bind-end');});
  await Promise.resolve();
  const obsolete=q.enqueue(generation,async()=>history.push('obsolete'));
  q.activate(null);
  const cleanup=q.cleanup(async()=>history.push('unregister'));
  const next=q.activate({dormId:dorm,memberId:dorm});
  const fresh=q.enqueue(next,async()=>history.push('new-bind'));
  release();await Promise.all([first,obsolete,cleanup,fresh]);
  assert.deepEqual(history,['bind-start','bind-end','unregister','new-bind']);
});
test('registration failure does not poison later queued cleanup', async () => {
  const q = new PushBindingQueue();const generation=q.activate({dormId:dorm,memberId:id});
  await assert.rejects(q.enqueue(generation,async()=>{throw new Error('offline');}));
  let cleaned=false;await q.cleanup(async()=>{cleaned=true;});assert.equal(cleaned,true);
});
