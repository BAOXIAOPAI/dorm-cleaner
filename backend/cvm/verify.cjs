// Synthetic HTTP acceptance. Run ONLY against the isolated test service.
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const base = process.env.CVM_TEST_URL || 'http://127.0.0.1:8787';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw Error('Requires loopback test URL / SSH tunnel');
const timings=[];
async function request(path,body,token) {
  const at=performance.now();
  const response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const value=await response.json();timings.push(performance.now()-at);
  return {status:response.status,value};
}
async function session() {
  const r=await request('/v1/session',{});assert.equal(r.status,201);assert.match(r.value.token,/^[A-Za-z0-9_-]{43}$/);return r.value.token;
}
async function rpc(token,name,args,status=200) {
  const r=await request('/v1/rpc/'+name,args,token);assert.equal(r.status,status,`${name}: ${r.value?.code}`);return r.value;
}
async function main() {
  const leader=await session(),a=await session(),b=await session(),outsider=await session();
  const join=(token,name,code='',creating=false,pin='5839')=>rpc(token,'join_or_create_dorm',{
    p_dorm_name:creating?'CVM synthetic acceptance':'',p_dorm_code:code,p_member_name:name,p_pin:pin,p_is_creating:creating,
  });
  const l=await join(leader,'leader','',true);
  assert.ok(!JSON.stringify(l).includes('5839'));assert.ok(!JSON.stringify(l).includes('pin_hash'));
  const did=l.dorm.id,lid=l.member.id;
  const x=await join(a,'a',l.dorm.code),y=await join(b,'b',l.dorm.code);
  const other=await join(outsider,'outside','',true);
  let task=await rpc(leader,'create_cleaning_task',{p_dorm_id:did,p_actor_id:lid,p_title:'Synthetic task',p_description:'',p_member_ids:[x.member.id,y.member.id]});
  const tid=task.id;
  const late=await session(),z=await join(late,'late',l.dorm.code);
  let details=await rpc(leader,'get_dorm_details',{p_dorm_id:did});
  assert.equal(details.tasks[0].rosters.length,2,'joining never enrolls');
  await rpc(outsider,'sync_dorm',{p_dorm_id:did,p_member_id:other.member.id},403);
  await rpc(a,'configure_task_roster',{p_task_id:tid,p_actor_id:x.member.id,p_member_ids:[x.member.id]},403);
  await rpc(outsider,'get_dorm_details',{p_dorm_id:did},403);
  const poll=await rpc(a,'create_cleaning_poll',{p_dorm_id:did,p_task_id:tid,p_actor_id:x.member.id,p_reason:'synthetic'});
  assert.equal(poll.threshold,2);assert.equal(poll.status,'ACTIVE');
  task=await rpc(leader,'configure_task_roster',{p_task_id:tid,p_actor_id:lid,p_member_ids:[y.member.id,x.member.id]});
  assert.equal(task.activePoll.targetMemberId,y.member.id);
  assert.deepEqual(task.activePoll.eligibleMemberIds,poll.eligibleMemberIds);assert.equal(task.activePoll.agreeCount,1);
  const votes=await Promise.all([0,1].map(()=>request('/v1/rpc/cast_cleaning_vote',{p_poll_id:poll.id,p_actor_id:y.member.id,p_decision:'AGREE'},b)));
  assert.ok(votes.some(r=>r.status===200));
  details=await rpc(leader,'get_dorm_details',{p_dorm_id:did});
  assert.equal(details.tasks[0].status,'PENDING_CLEAN');
  await rpc(a,'complete_cleaning',{p_task_id:tid,p_actor_id:x.member.id,p_note:''},403);
  const completed=await Promise.all([0,1].map(()=>request('/v1/rpc/complete_cleaning',{p_task_id:tid,p_actor_id:lid,p_note:'delegated synthetic'},leader)));
  assert.equal(completed.filter(r=>r.status===200).length,1);
  assert.equal(completed.filter(r=>r.status===409).length,1);
  details=await rpc(leader,'get_dorm_details',{p_dorm_id:did});
  assert.equal(details.logs.length,1);assert.equal(details.logs[0].memberId,y.member.id);assert.equal(details.tasks[0].currentRosterIndex,1);
  const snapshot=await rpc(a,'sync_dorm',{p_dorm_id:did,p_member_id:x.member.id});
  assert.ok(snapshot.notifications.items.length>0);assert.ok(snapshot.notifications.items.every(n=>n.member_id===x.member.id));
  await rpc(a,'read_member_messages',{p_dorm_id:did,p_member_id:y.member.id},403);
  await rpc(a,'maintain_notifications',{},400);
  const stolen=await request('/v1/rpc/sync_dorm',{p_dorm_id:did,p_member_id:lid},'a'.repeat(43));assert.equal(stolen.status,401);
  const rebound=await session();
  const wrong=await join(rebound,'a',l.dorm.code,false,'0000');assert.equal(wrong.error,'PIN_INVALID');
  const bound=await join(rebound,'a',l.dorm.code);assert.equal(bound.member.id,x.member.id);
  await rpc(a,'sync_dorm',{p_dorm_id:did,p_member_id:x.member.id},403);
  assert.equal((await request('/v1/session/renew',{},rebound)).status,200);
  assert.equal((await request('/v1/session/logout',{},rebound)).status,200);
  assert.equal((await request('/v1/session/renew',{},rebound)).status,401);
  // Leave only synthetic fixture records, for restart/backup comparison. No cleanup of unknown rows.
  timings.sort((a,b)=>a-b);
  console.log(JSON.stringify({ok:true,checks:['auth','tenant isolation','manual roster','frozen vote','concurrent votes','concurrent completion','delegated credit','personal messages','PIN rebind','renew/revoke'],requests:timings.length,p95Ms:Math.round(timings[Math.floor(timings.length*.95)]),maxMs:Math.round(timings.at(-1))}));
}
main().catch(error=>{console.error(JSON.stringify({ok:false,error:error.message}));process.exitCode=1;});
