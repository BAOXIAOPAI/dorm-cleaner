const test=require('node:test'),assert=require('node:assert/strict');
const {subscribeCvmRealtime}=require('../src/api/cvmRealtime.ts');
const {CloudBaseDataProvider}=require('../src/api/cloudbaseDataProvider.ts');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fixture(session=async()=>({token:'a'.repeat(43)})){
  const sockets=[],changes=[];let activity;
  const stop=subscribeCvmRealtime({
    session,active:()=>true,onActivity:cb=>{activity=cb;return()=>{activity=null;};},retryMs:5,handshakeMs:1000,
    connect:()=>{const socket={send:v=>socket.sent.push(JSON.parse(v)),sent:[],close:()=>{socket.closed=true;}};sockets.push(socket);return socket;},
  },{dormId:'dorm',memberId:'member'},()=>changes.push('refresh'));
  return{sockets,changes,stop,activity:v=>activity?.(v)};
}
test('CVM realtime authenticates in the first frame, refreshes on ready/reconnect and only while active',async()=>{
  const f=fixture();try{
    const first=f.sockets[0];first.onopen();await tick();
    assert.equal(first.sent.length,1);assert.equal(first.sent[0].type,'subscribe');
    first.onmessage({data:'{"type":"change"}'});assert.equal(f.changes.length,0);
    first.onmessage({data:'{"type":"ready"}'});first.onmessage({data:'{"type":"change"}'});
    assert.equal(f.changes.length,2);
    const stale=first.onmessage;
    f.activity(false);assert.equal(first.closed,true);stale({data:'{"type":"change"}'});assert.equal(f.changes.length,2);
    await delay(10);assert.equal(f.sockets.length,1);
    f.activity(true);assert.equal(f.sockets.length,2);
    f.sockets[1].onmessage({data:'{"type":"ready"}'});assert.equal(f.changes.length,3);
    f.sockets[1].onclose({code:1012});await delay(15);assert.equal(f.sockets.length,3);
  }finally{f.stop();}
});
test('CVM realtime rejects stale auth completions and stops reconnecting revoked identities',async()=>{
  let finish;const f=fixture(()=>new Promise(resolve=>{finish=resolve;}));
  f.sockets[0].onopen();f.stop();finish({token:'private'});await tick();assert.equal(f.sockets[0].sent.length,0);
  const revoked=fixture();try{
    revoked.sockets[0].onclose({code:4001});await delay(15);assert.equal(revoked.sockets.length,1);
    revoked.activity(false);revoked.activity(true);assert.equal(revoked.sockets.length,1);
  }finally{revoked.stop();}
});
test('a realtime hint invalidates provider cache; old identity callbacks cannot refresh after login/logout',async()=>{
  const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const identity={dorm:{id:id(1)},member:{id:id(2),dormId:id(1),role:'LEADER'}};
  const subscriptions=[];let title='before',reads=0;
  const p=new CloudBaseDataProvider({ensureSession:async()=>{},logout:async()=>{},
    subscribe:(scope,changed)=>{const sub={scope,changed};subscriptions.push(sub);return()=>{sub.stopped=true;};},
    rpc:async name=>name==='join_or_create_dorm'?identity:name==='sync_dorm'?(reads++,{details:{dorm:identity.dorm,members:[identity.member],tasks:[{title}],logs:[]},notifications:{items:[],unread:0}}):null,
  });
  const params={dormCode:'ABCDEF',memberName:'test',pinCode:'1234',isCreating:false};
  await p.joinOrCreateDorm(params);await p.getDormDetails(id(1));assert.equal(reads,1);
  let notifications=0;const detach=p.subscribeToChanges(id(1),()=>{notifications++;});await tick();notifications=0;
  title='after';subscriptions[0].changed();assert.equal(notifications,1);
  assert.equal((await p.getDormDetails(id(1))).tasks[0].title,'after');assert.equal(reads,2);
  await p.joinOrCreateDorm(params);assert.equal(subscriptions[0].stopped,true);
  notifications=0;subscriptions[0].changed();assert.equal(notifications,0);
  await p.logout();assert.equal(subscriptions[1].stopped,true);subscriptions[1].changed();assert.equal(notifications,0);detach();
});
