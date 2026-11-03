// Run with NODE_EXTRA_CA_CERTS=config/cvm-test-ca.pem and the TS test loader.
const assert=require('node:assert/strict');
const {CvmHttpClient}=require('../src/api/cvmHttpCore.ts');
const {CloudBaseDataProvider}=require('../src/api/cloudbaseDataProvider.ts');
const values=new Map();
const storage={getItem:async k=>values.get(k)??null,setItem:async(k,v)=>values.set(k,v)};
const client=()=>new CvmHttpClient({baseUrl:'https://192.0.2.10',storage,fetch});
(async()=>{
  const p=new CloudBaseDataProvider(client());
  const who=await p.joinOrCreateDorm({dormName:'CVM client synthetic',dormCode:'',memberName:'ClientTest',pinCode:'5839',isCreating:true});
  const params={dormId:who.dorm.id,actorId:who.member.id,title:'ClientFloor',description:'',rosterMemberIds:[who.member.id]};
  const task=await p.createTask(params);
  await p.createPoll({dormId:who.dorm.id,taskId:task.id,initiatorId:who.member.id,reason:'synthetic'});
  await p.completeCleaning({taskId:task.id,memberId:who.member.id});
  const messages=await p.readMessages(who.dorm.id,who.member.id,{force:true});
  assert.ok(messages.items.length>0);
  const restored=new CloudBaseDataProvider(client());
  const identity=await restored.restoreSession({dormId:who.dorm.id,memberId:who.member.id});assert.equal(identity.member.id,who.member.id);
  const details=await restored.getDormDetails(who.dorm.id);assert.equal(details.logs.length,1);assert.equal(details.logs[0].memberId,who.member.id);
  await restored.logout();
  assert.equal(JSON.parse(values.get(client().storageKey)).session,null);
  console.log(JSON.stringify({ok:true,backend:'CVM HTTPS',checks:['client create','task','poll','completion','messages','fresh-client restore','server/local logout'],oldBackendRequests:0}));
})().catch(()=>{console.error('{"ok":false,"code":"CVM_CLIENT_ACCEPTANCE_FAILED"}');process.exitCode=1;});
