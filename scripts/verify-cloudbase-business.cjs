// Actual user-token integration against CloudBase, with synthetic fixtures only.
require('./test.cjs');
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'), assert=require('node:assert/strict');
const {verificationEnv}=require('./cloudbase-verify-env.cjs');
const {CloudBaseHttpClient,CloudBaseHttpError}=require('../src/api/cloudbaseHttpCore.ts');
const env=verificationEnv(), root=path.resolve(__dirname,'../dist/cloudbase-business');
fs.mkdirSync(root,{recursive:true,mode:0o700});
const report={at:new Date().toISOString(),phase:'synthetic-business',checks:[]};
const fixtureFile=path.join(root,'fixtures.json');
const fixtures=fs.existsSync(fixtureFile)?JSON.parse(fs.readFileSync(fixtureFile,'utf8')).dormIds:[];
if(!Array.isArray(fixtures)||fixtures.some(id=>typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)))throw new Error('Invalid synthetic fixture manifest');
function client(actor){
 const file=path.join(root,`${actor}-auth.json`);
 return new CloudBaseHttpClient({envId:env.EXPO_PUBLIC_CLOUDBASE_ENV_ID,publishableKey:env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY,
  storageNamespace:'cloudbase_business',randomUUID:()=>crypto.randomUUID(),fetch,
  storage:{getItem:async()=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):null,setItem:async(_k,v)=>fs.writeFileSync(file,v,{mode:0o600})}});
}
async function check(name,work){await work();report.checks.push({name,passed:true});console.log(`PASS ${name}`);}
const denied=work=>assert.rejects(work,e=>e instanceof CloudBaseHttpError&&e.code==='PERMISSION');
async function main(){
 const users=Array.from({length:6},(_,i)=>client(`member-${i}`));
 const join=(c,code,name,create=false)=>c.rpc('join_or_create_dorm',{p_dorm_name:create?`__CB_CHECK_${crypto.randomUUID().slice(0,8)}`:'',p_dorm_code:code,p_member_name:name,p_pin:'123456',p_is_creating:create});
 let leader,members,task,poll;
 await check('six synthetic members and an empty new dorm',async()=>{
  leader=await join(users[0],'','测试舍长',true);fixtures.push(leader.dorm.id);
  fs.writeFileSync(path.join(root,'fixtures.json'),JSON.stringify({dormIds:fixtures}),{mode:0o600});
  members=[leader];for(let i=1;i<6;i++)members.push(await join(users[i],leader.dorm.code,`测试成员${i}`));
  const s=await users[0].rpc('sync_dorm',{p_dorm_id:leader.dorm.id,p_member_id:leader.member.id});
  assert.equal(s.details.members.length,6);assert.equal(s.details.tasks.length,0);
  assert.ok(members.every(m=>!('pinCode' in m.member)&&!('pin_hash' in m.member)));
  task=await users[0].rpc('create_cleaning_task',{p_dorm_id:leader.dorm.id,p_actor_id:leader.member.id,p_title:'合成清洁回归',p_description:'',p_member_ids:members.map(m=>m.member.id)});
 });
 await check('half threshold, private messages and forged actors',async()=>{
  await denied(()=>users[1].rpc('create_cleaning_task',{p_dorm_id:leader.dorm.id,p_actor_id:leader.member.id,p_title:'伪造',p_description:'',p_member_ids:[leader.member.id]}));
  poll=await users[1].rpc('create_cleaning_poll',{p_dorm_id:leader.dorm.id,p_task_id:task.id,p_actor_id:members[1].member.id,p_reason:'合成验证'});
  assert.equal(poll.threshold,3);assert.equal(poll.eligibleMemberIds.length,6);assert.equal(poll.targetMemberId,leader.member.id);
  const s=await users[1].rpc('sync_dorm',{p_dorm_id:leader.dorm.id,p_member_id:members[1].member.id});
  assert.ok(s.notifications.items.length>0);
  assert.ok(s.notifications.items.every(n=>n.member_id===members[1].member.id));
  await denied(()=>users[1].rpc('read_member_messages',{p_dorm_id:leader.dorm.id,p_member_id:members[2].member.id}));
  for(const i of [2,3]) await users[i].rpc('cast_cleaning_vote',{p_poll_id:poll.id,p_actor_id:members[i].member.id,p_decision:'AGREE'});
 });
 await check('concurrent completion creates exactly one log and advances once',async()=>{
  const results=await Promise.allSettled(Array.from({length:2},()=>users[0].rpc('complete_cleaning',{p_task_id:task.id,p_actor_id:leader.member.id,p_note:'合成履约'})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const s=await users[0].rpc('sync_dorm',{p_dorm_id:leader.dorm.id,p_member_id:leader.member.id});
  assert.equal(s.details.logs.length,1);assert.equal(s.details.logs[0].memberId,leader.member.id);assert.equal(s.details.tasks[0].currentRosterIndex,1);
 });
 await check('cross-dorm reads and public key access are rejected',async()=>{
  const outsider=client('outsider');const other=await join(outsider,'','另舍长',true);fixtures.push(other.dorm.id);
  fs.writeFileSync(path.join(root,'fixtures.json'),JSON.stringify({dormIds:fixtures}),{mode:0o600});
  await denied(()=>outsider.rpc('get_dorm_details',{p_dorm_id:leader.dorm.id}));
  const r=await fetch(`https://${env.EXPO_PUBLIC_CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/get_dorm_details`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY}`},body:JSON.stringify({p_dorm_id:leader.dorm.id}),signal:AbortSignal.timeout(15000)});
  assert.ok([401,403].includes(r.status));
 });
 await check('PIN switching retains member UUID and revokes the old device',async()=>{
  await users[5].rpc('logout_member_session',{});
  const rebound=await join(users[5],leader.dorm.code,'测试舍长');assert.equal(rebound.member.id,leader.member.id);
  assert.equal(await users[0].rpc('restore_member_session',{p_dorm_id:leader.dorm.id,p_member_id:leader.member.id}),null);
  await denied(()=>users[5].rpc('sync_dorm',{p_dorm_id:leader.dorm.id,p_member_id:members[5].member.id}));
  await users[5].rpc('logout_member_session',{});
  assert.equal(await users[5].rpc('restore_member_session',{p_dorm_id:leader.dorm.id,p_member_id:leader.member.id}),null);
 });
 fs.writeFileSync(path.join(root,'report.json'),JSON.stringify(report,null,2),{mode:0o600});
 console.log(`Verified ${report.checks.length} real business checks. Exact synthetic fixture IDs are in the private local manifest.`);
}
main().catch(error=>{console.error({code:error instanceof CloudBaseHttpError?error.code:'CHECK_FAILED',phase:error instanceof CloudBaseHttpError?error.phase:'assertion',passed:report.checks.length});process.exitCode=1;});
