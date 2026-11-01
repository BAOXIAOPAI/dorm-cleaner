const test=require('node:test'), assert=require('node:assert/strict');
const {CloudBaseDataProvider}=require('../src/api/cloudbaseDataProvider.ts');
const {CloudBaseHttpError}=require('../src/api/cloudbaseHttpCore.ts');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const identity=n=>({dorm:{id:id(1),name:'测试寝室',code:'ABCDEF',leaderId:id(2),createdAt:new Date().toISOString()},member:{id:id(n),dormId:id(1),name:`成员${n}`,role:n===2?'LEADER':'MEMBER',createdAt:new Date().toISOString(),avatarColor:'#994C36'}});
const params={dormCode:' abcdef ',memberName:' 甲 ',pinCode:'123456',isCreating:false};
const snapshot=who=>({details:{dorm:who.dorm,members:[who.member],tasks:[],logs:[]},notifications:{items:[],unread:0}});
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function setup(handler){const calls=[];const client={ensureSession:async()=>({}),logout:async()=>{},rpc:async(name,args)=>{calls.push({name,args});return handler(name,args);}};return {provider:new CloudBaseDataProvider(client),calls,client};}
test('manual roster edits use the additive immediate-reassignment RPC',async()=>{
 const who=identity(2);const s=setup(async name=>name==='join_or_create_dorm'?who:null);
 await s.provider.joinOrCreateDorm(params);await s.provider.updateTaskRoster(id(9),[id(3)],who.member.id);
 assert.deepEqual(s.calls.at(-1),{name:'configure_task_roster',args:{p_task_id:id(9),p_actor_id:who.member.id,p_member_ids:[id(3)]}});
});
test('business provider shares one authorized snapshot between dorm and personal messages',async()=>{
 const who=identity(2),gate=defer();let syncs=0;
 const s=setup(async name=>name==='join_or_create_dorm'?who:(syncs++,await gate.promise,snapshot(who)));
 await s.provider.joinOrCreateDorm(params);
 const room=s.provider.getDormDetails(who.dorm.id),messages=s.provider.readMessages(who.dorm.id,who.member.id);
 gate.resolve();assert.equal((await room).dorm.id,who.dorm.id);assert.deepEqual(await messages,{items:[],unread:0});
 assert.equal(syncs,1);assert.equal(s.calls[0].args.p_dorm_code,'ABCDEF');
 // Snapshot events can be consumed after slow local storage without creating another read loop.
 await s.provider.readMessages(who.dorm.id,who.member.id,{snapshotOnly:true});assert.equal(syncs,1);
});
test('PIN failure preserves the previous binding; switching rejects an old in-flight response',async()=>{
 const a=identity(2),b=identity(3),gate=defer();let who=a,fail=false,hold=false;
 const s=setup(async name=>{if(name==='join_or_create_dorm'){if(fail)throw new CloudBaseHttpError('PIN_INVALID','rpc');return who;}if(hold){hold=false;await gate.promise;return snapshot(a);}return snapshot(who);});
 await s.provider.joinOrCreateDorm(params);fail=true;
 await assert.rejects(s.provider.joinOrCreateDorm(params),e=>e.code==='AUTH_REQUIRED');
 assert.equal((await s.provider.getDormDetails(a.dorm.id)).members[0].id,a.member.id);
 hold=true;const old=s.provider.getDormDetails(a.dorm.id,{force:true});const refused=assert.rejects(old,e=>e.code==='AUTH_REQUIRED');
 fail=false;who=b;await s.provider.joinOrCreateDorm(params);gate.resolve();await refused;
 assert.equal((await s.provider.getDormDetails(b.dorm.id)).members[0].id,b.member.id);
 await assert.rejects(s.provider.readMessages(a.dorm.id,a.member.id),e=>e.code==='AUTH_REQUIRED');
});
test('business provider rejects a cross-member message payload and handles null session restore',async()=>{
 const who=identity(2);
 const s=setup(async name=>name==='join_or_create_dorm'?who:name==='restore_member_session'?null:{...snapshot(who),notifications:{items:[{id:id(8),dorm_id:id(1),member_id:id(3),kind:'POLL_STARTED',task_id:id(5),poll_id:id(6),title:'测试',body:'测试',created_at:new Date().toISOString(),read_at:null,alert:true}],unread:1}});
 await s.provider.joinOrCreateDorm(params);
 await assert.rejects(s.provider.readMessages(who.dorm.id,who.member.id),e=>e.code==='INVALID_RESPONSE');
 assert.equal(await s.provider.restoreSession({dormId:who.dorm.id,memberId:who.member.id}),null);
 await assert.rejects(s.provider.getDormDetails(who.dorm.id),e=>e.code==='AUTH_REQUIRED');
});
test('a timed-out write is not retried or presented as a successful state update',async()=>{
 const who=identity(2);let writes=0;
 const s=setup(async name=>{if(name==='join_or_create_dorm')return who;if(name==='complete_cleaning'){writes++;throw new CloudBaseHttpError('TIMEOUT','rpc');}return snapshot(who);});
 await s.provider.joinOrCreateDorm(params);
 await assert.rejects(s.provider.completeCleaning({taskId:id(5),memberId:who.member.id}),e=>e.code==='TIMEOUT');
 assert.equal(writes,1);
});
test('friendly provider errors preserve server backoff without exposing response text',async()=>{
 const who=identity(2);let reads=0;
 const s=setup(async name=>{if(name==='join_or_create_dorm')return who;reads++;throw new CloudBaseHttpError('HTTP_ERROR','rpc',503,120000);});
 await s.provider.joinOrCreateDorm(params);
 await assert.rejects(s.provider.getDormDetails(who.dorm.id),e=>e.code==='HTTP_ERROR'&&e.status===503&&e.retryAfterMs===120000);
 await assert.rejects(s.provider.getDormDetails(who.dorm.id));assert.equal(reads,1);
 await assert.rejects(s.provider.getDormDetails(who.dorm.id,{force:true}));assert.equal(reads,2);
});
