const test=require('node:test');
const assert=require('node:assert/strict');
const {ScopedSync}=require('../src/api/scopedSync.ts');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const tick=()=>new Promise(r=>setImmediate(r));
test('sync merges concurrent dorm/message reads and reuses the freshly committed snapshot',async()=>{
 const gate=deferred();let calls=0;let notices=0;
 const sync=new ScopedSync(async()=>{calls++;await gate.promise;return {details:'room',messages:'mine'};});
 sync.activate('env:dorm:member');sync.subscribe(()=>notices++);
 const a=sync.read('env:dorm:member'),b=sync.read('env:dorm:member');gate.resolve();
 const results=await Promise.all([a,b]);assert.deepEqual(results[0],results[1]);
 await sync.read('env:dorm:member');assert.equal(calls,1);assert.equal(notices,1);
});
test('writes during a pending read produce one follow-up and never publish its pre-write snapshot',async()=>{
 const gate=deferred();let calls=0;const seen=[];
 const sync=new ScopedSync(async()=>{const n=++calls;if(n===1)await gate.promise;return n;});
 sync.activate('a');sync.subscribe(()=>seen.push(sync.lastSyncedAt()));
 const a=sync.read('a');await tick();sync.invalidate();sync.invalidate();sync.invalidate();
 const b=sync.read('a');gate.resolve();assert.deepEqual(await Promise.all([a,b]),[2,2]);
 assert.equal(calls,2);assert.equal(seen.length,1);
});
test('identity changes reject old reads and notifications; old callers cannot reactivate a previous scope',async()=>{
 const gate=deferred();let notices=0;
 const sync=new ScopedSync(async s=>{if(s==='old')await gate.promise;return s;});
 sync.activate('old');sync.subscribe(()=>notices++);const old=sync.read('old');
 const failure=assert.rejects(old,e=>e.code==='AUTH_REQUIRED');
 sync.activate('new');assert.equal(await sync.read('new'),'new');gate.resolve();await failure;
 await assert.rejects(sync.read('old'),e=>e.code==='AUTH_REQUIRED');assert.equal(notices,1);
});
test('transient failures back off across triggers, permission failures stop, and explicit manual refresh can retry',async()=>{
 let now=0,calls=0;let error=Object.assign(new Error('network'),{code:'NETWORK'});
 const sync=new ScopedSync(async()=>{calls++;if(error)throw error;return 'recovered';},()=>now);
 sync.activate('a');await assert.rejects(sync.read('a'));now=10000;await assert.rejects(sync.read('a'));assert.equal(calls,1);
 now=15000;await assert.rejects(sync.read('a'));now=30000;await assert.rejects(sync.read('a'));assert.equal(calls,2);
 now=45000;error=Object.assign(new Error('permission'),{code:'PERMISSION'});await assert.rejects(sync.read('a'));
 now=999999;await assert.rejects(sync.read('a'));assert.equal(calls,3);
 error=null;assert.equal(await sync.read('a',true),'recovered');assert.equal(calls,4);
});
