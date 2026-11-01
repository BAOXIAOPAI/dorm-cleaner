// Only creates a new named synthetic dorm; never changes a phone-test dorm.
require('./test.cjs');
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {verificationEnv}=require('./cloudbase-verify-env.cjs');
const {CloudBaseHttpClient}=require('../src/api/cloudbaseHttpCore.ts');
const env=verificationEnv();
function client(){const values=new Map();return new CloudBaseHttpClient({envId:env.EXPO_PUBLIC_CLOUDBASE_ENV_ID,publishableKey:env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY,
 storage:{getItem:async k=>values.get(k)??null,setItem:async(k,v)=>{values.set(k,v);}},randomUUID:()=>crypto.randomUUID(),fetch});}
async function main(){
 const clients=[client(),client(),client()];const root='dist/cloudbase-rosters';fs.mkdirSync(root,{recursive:true});
 const name=`__CB_ROSTER_${crypto.randomUUID().slice(0,8)}`;
 const enter=(c,member,creating=false,code='')=>c.rpc('join_or_create_dorm',{p_dorm_name:creating?name:'',p_dorm_code:code,p_member_name:member,p_pin:'5678',p_is_creating:creating});
 const leader=await enter(clients[0],'测试舍长',true),dorm=leader.dorm.id;
 fs.writeFileSync(`${root}/fixture.json`,JSON.stringify({dormId:dorm,name,at:new Date().toISOString()},null,2),{mode:0o600});
 const task=await clients[0].rpc('create_cleaning_task',{p_dorm_id:dorm,p_actor_id:leader.member.id,p_title:'指定任务',p_description:'',p_member_ids:[leader.member.id]});
 const a=await enter(clients[1],'测试甲',false,leader.dorm.code),b=await enter(clients[2],'测试乙',false,leader.dorm.code);
 const details=()=>clients[0].rpc('get_dorm_details',{p_dorm_id:dorm},{readOnly:true});
 assert.equal((await details()).tasks[0].rosters.length,1);
 let poll=await clients[1].rpc('create_cleaning_poll',{p_dorm_id:dorm,p_task_id:task.id,p_actor_id:a.member.id,p_reason:'换班回归'});
 const configure=ids=>clients[0].rpc('configure_task_roster',{p_task_id:task.id,p_actor_id:leader.member.id,p_member_ids:ids});
 let changed=await configure([a.member.id,b.member.id]);
 assert.equal(changed.activePoll.targetMemberId,a.member.id);assert.deepEqual(changed.activePoll.eligibleMemberIds,poll.eligibleMemberIds);assert.equal(changed.activePoll.agreeCount,1);
 await clients[2].rpc('cast_cleaning_vote',{p_poll_id:poll.id,p_actor_id:b.member.id,p_decision:'AGREE'});
 await configure([b.member.id,a.member.id]);
 await assert.rejects(clients[1].rpc('complete_cleaning',{p_task_id:task.id,p_actor_id:a.member.id,p_note:''}),e=>e.code==='PERMISSION');
 await clients[0].rpc('complete_cleaning',{p_task_id:task.id,p_actor_id:leader.member.id,p_note:'合成改派'});
 let d=await details();assert.equal(d.logs.length,1);assert.equal(d.logs[0].memberId,b.member.id);
 assert.equal(d.tasks[0].rosters[d.tasks[0].currentRosterIndex].memberId,a.member.id);
 await configure([a.member.id]);assert.equal((await details()).logs[0].memberId,b.member.id);
 poll=await clients[0].rpc('create_cleaning_poll',{p_dorm_id:dorm,p_task_id:task.id,p_actor_id:leader.member.id,p_reason:'并发完成'});
 await configure([b.member.id,a.member.id]);
 const attempts=await Promise.allSettled([clients[0],clients[2]].map((c,i)=>c.rpc('complete_cleaning',{p_task_id:task.id,p_actor_id:i?b.member.id:leader.member.id,p_note:''})));
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
 d=await details();assert.equal(d.logs.length,2);assert.ok(d.logs.every(l=>l.memberId===b.member.id));
 const report={at:new Date().toISOString(),noAutoEnrollment:true,immediateVotingAndPendingReassignment:true,frozenElectorate:true,oldCleanerDenied:true,attributionCorrect:true,concurrentCompletionOnce:true};
 fs.writeFileSync(`${root}/report.json`,JSON.stringify(report,null,2),{mode:0o600});console.log('PASS real user tokens: manual subsets, live reassignment, preserved votes, attribution and concurrent completion');
}
main().catch(e=>{console.error('Synthetic roster verification failed:',typeof e?.code==='string'?e.code:'CHECK_FAILED');process.exitCode=1;});
