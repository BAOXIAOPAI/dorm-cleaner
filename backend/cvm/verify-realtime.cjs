// Synthetic actors only; works against the constrained API in a disposable DB,
// or the dedicated CVM ingress without changing/deleting existing user records.
const assert=require('node:assert/strict');
const {WebSocket}=require('ws');
const {performance}=require('node:perf_hooks');
const base=process.env.CVM_TEST_URL||'http://127.0.0.1:8787';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)&&base!=='https://192.0.2.10')throw Error('Unexpected test destination');
const socketUrl=base.replace(/^http/,'ws')+'/v1/realtime';
const sockets=[];
async function rpc(token,name,args){
  const r=await fetch(base+'/v1/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(args),signal:AbortSignal.timeout(12000)});
  assert.equal(r.status,200,name);return r.json();
}
async function actor(name,code){
  const r=await fetch(base+'/v1/session',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(r.status,201);const {token}=await r.json();
  const identity=await rpc(token,'join_or_create_dorm',{p_dorm_name:'Realtime acceptance',p_dorm_code:code||'',p_member_name:name,p_pin:'5839',p_is_creating:!code});
  return {token,...identity};
}
function subscribe(actor,override={}){
  const ws=new WebSocket(socketUrl);sockets.push(ws);const messages=[],waiters=[];
  let closed=false,code;
  ws.on('open',()=>ws.send(JSON.stringify({type:'subscribe',token:actor.token,dormId:actor.dorm.id,memberId:actor.member.id,...override})));
  ws.on('message',raw=>{const m=JSON.parse(raw);assert.deepEqual(Object.keys(m),['type']);messages.push(m.type);for(const resolve of waiters.splice(0))resolve();});
  ws.on('close',c=>{closed=true;code=c;for(const resolve of waiters.splice(0))resolve();});
  ws.on('error',()=>{});
  async function until(predicate){
    const end=Date.now()+6000;
    while(!predicate()){
      if(Date.now()>end)throw Error('Realtime acceptance timed out');
      await new Promise(resolve=>{const timer=setTimeout(resolve,100);waiters.push(()=>{clearTimeout(timer);resolve();});});
    }
  }
  return {messages,ready:()=>until(()=>messages.includes('ready')),change:()=>until(()=>messages.includes('change')),closed:()=>until(()=>closed),get code(){return code;},clear(){messages.length=0;}};
}
async function main(){
  const a=await actor('realtime-leader'),b=await actor('realtime-member',a.dorm.code),outside=await actor('realtime-outside');
  const x=subscribe(a),y=subscribe(b),z=subscribe(outside);
  await Promise.all([x.ready(),y.ready(),z.ready()]);
  const invalid=subscribe(outside,{dormId:a.dorm.id,memberId:b.member.id});await invalid.closed();assert.equal(invalid.code,4001);
  x.clear();y.clear();z.clear();const at=performance.now();
  const task=await rpc(a.token,'create_cleaning_task',{p_dorm_id:a.dorm.id,p_actor_id:a.member.id,p_title:'Realtime synthetic floor',p_description:'',p_member_ids:[b.member.id]});
  await Promise.all([x.change(),y.change()]);const latencyMs=Math.round(performance.now()-at);
  assert.ok(latencyMs<6000);assert.deepEqual(z.messages,[],'unrelated dorm gets no hint');
  const snapshot=await rpc(b.token,'sync_dorm',{p_dorm_id:b.dorm.id,p_member_id:b.member.id});
  assert.ok(snapshot.details.tasks.some(t=>t.id===task.id));
  const rebound=await actor('realtime-member',a.dorm.code);assert.equal(rebound.member.id,b.member.id);
  await y.closed();assert.equal(y.code,4001,'PIN rebind revokes old realtime connection');
  await rpc(a.token,'logout_member_session',{});await x.closed();assert.equal(x.code,4001);
  for(const actor of [a,b,outside,rebound])await fetch(base+'/v1/session/logout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+actor.token},body:'{}'});
  console.log(JSON.stringify({ok:true,checks:['WSS/auth','commit hint','same dorm sync','cross-dorm rejection','PIN rebind revocation','logout revocation','no business payload'],latencyMs}));
}
main().catch(error=>{console.error(JSON.stringify({ok:false,error:error.message}));process.exitCode=1;}).finally(()=>{for(const ws of sockets)ws.terminate();});
