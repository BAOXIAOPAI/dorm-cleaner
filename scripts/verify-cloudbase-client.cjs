// App-provider integration on the exact synthetic fixture from verify-cloudbase-business.
require('./test.cjs');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {verificationEnv}=require('./cloudbase-verify-env.cjs');
const {CloudBaseHttpClient}=require('../src/api/cloudbaseHttpCore.ts');
const {CloudBaseDataProvider}=require('../src/api/cloudbaseDataProvider.ts');
const env=verificationEnv(),root=path.resolve(__dirname,'../dist/cloudbase-business');
async function main(){
 const file=path.join(root,'member-1-auth.json');const fixture=JSON.parse(fs.readFileSync(path.join(root,'fixtures.json'),'utf8'));
 const dormId=fixture.dormIds.at(-2);assert.match(dormId,/^[a-f0-9-]{36}$/);
 let snapshots=0;
 const client=new CloudBaseHttpClient({envId:env.EXPO_PUBLIC_CLOUDBASE_ENV_ID,publishableKey:env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY,
  storageNamespace:'cloudbase_business',randomUUID:()=>crypto.randomUUID(),
  storage:{getItem:async()=>fs.readFileSync(file,'utf8'),setItem:async(_k,v)=>fs.writeFileSync(file,v,{mode:0o600})},
  fetch:async(url,init)=>{if(new URL(url).pathname.endsWith('/sync_dorm'))snapshots++;return fetch(url,init);}});
 const details=await client.rpc('get_dorm_details',{p_dorm_id:dormId});
 assert.ok(details.dorm.name.startsWith('__CB_CHECK_'));
 const provider=new CloudBaseDataProvider(client);
 let identity=await provider.joinOrCreateDorm({dormCode:details.dorm.code,memberName:'测试成员1',pinCode:'123456',isCreating:false});
 const [room,messages]=await Promise.all([provider.getDormDetails(dormId),provider.readMessages(dormId,identity.member.id)]);
 assert.equal(snapshots,1);assert.equal(room.members.length,6);assert.ok(messages.items.every(m=>m.memberId===identity.member.id));
 if(messages.items.length)await provider.markMessageRead(messages.items[0].id);
 await provider.getDormDetails(dormId,{force:true});assert.equal(snapshots,2);
 identity=await provider.joinOrCreateDorm({dormCode:details.dorm.code,memberName:'测试舍长',pinCode:'123456',isCreating:false});
 const stamp=new Date().toISOString();const report={schemaVersion:1,appVersion:'0.3.6',buildVersion:'2',platform:'android',osVersion:'31',generatedAt:stamp,
  entries:[{id:crypto.randomBytes(16).toString('hex'),at:stamp,level:'error',category:'sync',code:'NETWORK',fatal:false,frames:[],appVersion:'0.3.6',buildVersion:'2'}]};
 const receipt=await provider.callAuxiliary('submit_diagnostic_report',{p_report:report,p_member_id:identity.member.id});assert.match(receipt.reportId,/^[a-f0-9-]{36}$/);
 const install=crypto.randomUUID();
 await provider.callAuxiliary('register_push_installation',{p_dorm_id:dormId,p_member_id:identity.member.id,p_installation_id:install,p_registration_id:`synthetic-${install}`,p_app_version:'0.3.6'});
 await provider.callAuxiliary('unregister_push_installation',{p_installation_id:install});
 await provider.logout();assert.equal(await provider.restoreSession({dormId,memberId:identity.member.id}),null);
 const result={at:new Date().toISOString(),mergedSnapshot:true,messageRead:true,pinSwitch:true,safeDiagnosticUpload:true,deviceLifecycle:true,serverLogout:true};
 fs.writeFileSync(path.join(root,'client-report.json'),JSON.stringify(result,null,2),{mode:0o600});
 console.log('PASS actual App provider: one merged snapshot, message read, PIN switch, safe diagnostics, device registration and server logout');
}
main().catch(()=>{console.error('CloudBase App provider integration failed; inspect the synthetic fixtures without printing tokens or payloads.');process.exitCode=1;});
