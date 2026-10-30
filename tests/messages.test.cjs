const test=require('node:test');const assert=require('node:assert/strict');
const {parseMessage,messageArrival}=require('../src/utils/messageCore.ts');
const id=n=>`00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const make=n=>parseMessage({id:id(n),dorm_id:id(90),member_id:id(91),task_id:id(92),poll_id:id(93),kind:'POLL_STARTED',title:'投票',body:'有新投票',created_at:'2026-10-30T00:00:00Z',read_at:null,alert:true});
test('initial sync does not replay old reminders and later sync deduplicates all paths',()=>{
 const a=make(1),b=make(2);const first=messageArrival([a],[],true);assert.deepEqual(first.alerts,[]);
 const second=messageArrival([b,a],first.seen,false);assert.deepEqual(second.alerts,[b]);
 assert.deepEqual(messageArrival([b,a],second.seen,false).alerts,[]);
});
test('self echoes and read messages remain in inbox without new banners; cache is bounded',()=>{
 const silent={...make(1),alert:false},read={...make(2),readAt:'2026-10-30T01:00:00Z'};
 assert.deepEqual(messageArrival([silent,read],[],false).alerts,[]);
 assert.equal(messageArrival(Array.from({length:550},(_,i)=>make(i)),[],false).seen.length,500);
});
test('reject invalid notification rows rather than route an untrusted payload',()=>{
 assert.throws(()=>parseMessage({id:'wrong'}));assert.throws(()=>parseMessage({...make(1)}));
});
