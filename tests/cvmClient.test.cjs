const test=require('node:test');
const assert=require('node:assert/strict');
const {CvmHttpClient}=require('../src/api/cvmHttpCore.ts');
const {CloudBaseDataProvider}=require('../src/api/cloudbaseDataProvider.ts');
const token='a'.repeat(43),url='https://192.0.2.10';
const now=Date.now(),expiry=new Date(now+30*86400000).toISOString();
function fixture(handler,stored) {
  const values=new Map(),calls=[];
  const storage={getItem:async k=>values.get(k)??null,setItem:async(k,v)=>values.set(k,v)};
  const client=new CvmHttpClient({baseUrl:url,storage,now:()=>now,timeoutMs:40,fetch:async(u,o)=>{
    calls.push({url:u,options:o});return handler(u,o,calls.length);
  }});
  if(stored!==undefined)values.set(client.storageKey,stored);
  return {client,calls,values,storage};
}
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const session=(expiresAt=now+30*86400000)=>JSON.stringify({version:1,session:{token,expiresAt}});
test('CVM client refuses plaintext/other hosts and does not touch previous auth records',async()=>{
  for(const baseUrl of ['http://192.0.2.10','https://other.invalid','https://192.0.2.10/']) {
    assert.throws(()=>new CvmHttpClient({baseUrl}),e=>e.code==='CONFIGURATION');
  }
  const f=fixture(()=>response({token,expiresAt:expiry}));
  f.values.set('@susu_cloudbase_business:v1:old:auth','old-session');
  await f.client.ensureSession();
  assert.equal(f.calls[0].url,url+'/v1/session');assert.equal(f.values.get('@susu_cloudbase_business:v1:old:auth'),'old-session');
  assert.match(f.client.storageKey,/cvm_test/);
});
test('corrupt/unwritable CVM auth storage preserves original records and makes no network call',async()=>{
  for(const stored of ['bad-json',JSON.stringify({version:1,session:{token:'bad'}})]) {
    const f=fixture(()=>{throw Error('must not run');},stored);
    await assert.rejects(f.client.ensureSession(),e=>e.code==='STORAGE');
    assert.equal(f.values.get(f.client.storageKey),stored);assert.equal(f.calls.length,0);
  }
  const f=fixture(()=>{throw Error('must not run');});f.storage.setItem=async()=>{throw Error('disk');};
  await assert.rejects(f.client.ensureSession(),e=>e.code==='STORAGE');assert.equal(f.calls.length,0);
});
test('concurrent CVM requests share one new auth session and bind only the opaque token',async()=>{
  const f=fixture(u=>response(u.endsWith('/session')?{token,expiresAt:expiry}:{ok:true}));
  await Promise.all([f.client.rpc('sync_dorm',{}),f.client.rpc('read_member_messages',{})]);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/session')).length,1);
  assert.ok(f.calls.slice(1).every(c=>c.options.headers.Authorization===`Bearer ${token}`));
  assert.ok(f.calls.every(c=>!('x-device-id' in c.options.headers)));
});
test('CVM renewal keeps the same identity token and expired auth needs explicit recovery',async()=>{
  const f=fixture(()=>response({expiresAt:expiry}),session(now+86400000));
  assert.equal((await f.client.ensureSession()).token,token);assert.equal(f.calls[0].url,url+'/v1/session/renew');
  const expired=fixture(()=>response({token:'b'.repeat(43),expiresAt:expiry}),session(now-1));
  await assert.rejects(expired.client.ensureSession(),e=>e.code==='HTTP401');assert.equal(expired.calls.length,0);
  assert.equal((await expired.client.recoverSession()).token,'b'.repeat(43));
});
test('failed CVM writes never replay or create a new identity; rejection is recovered only on explicit login',async()=>{
  const f=fixture(()=>response({code:'UNAUTHORIZED',message:'private server text'},401),session());
  await assert.rejects(f.client.rpc('complete_cleaning',{}),e=>e.code==='HTTP401'&&!e.message.includes('private'));
  assert.equal(f.calls.length,1);assert.ok(f.values.get(f.client.storageKey).includes(token));
  await assert.rejects(f.client.ensureSession(),e=>e.code==='HTTP401');assert.equal(f.calls.length,1);
  const timeout=fixture(()=>new Promise(()=>{}),session());
  await assert.rejects(timeout.client.rpc('complete_cleaning',{}),e=>e.code==='TIMEOUT');assert.equal(timeout.calls.length,1);
});
test('logout cancels an old login response and cannot resurrect credentials',async()=>{
  let finish;
  const f=fixture(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=f.client.ensureSession();const cancelled=assert.rejects(pending,e=>e.code==='CANCELLED');
  while(!finish)await new Promise(resolve=>setImmediate(resolve));
  await f.client.logout();finish(response({token,expiresAt:expiry}));await cancelled;
  assert.equal(JSON.parse(f.values.get(f.client.storageKey)).session,null);
});
test('CVM PIN failures and task/message flows use the reviewed business provider without alternate backends',async()=>{
  const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const identity={dorm:{id:id(1),code:'ABCDEF',name:'test'},member:{id:id(2),dormId:id(1),role:'LEADER'}};
  let bad=true;
  const f=fixture(u=>response(u.endsWith('/session')?{token,expiresAt:expiry}
    :u.endsWith('/join_or_create_dorm')?bad?{error:'PIN_INVALID'}:identity
    :u.endsWith('/sync_dorm')?{details:{dorm:identity.dorm,members:[identity.member],tasks:[],logs:[]},notifications:{items:[],unread:0}}:null));
  const p=new CloudBaseDataProvider(f.client);
  const params={dormCode:'ABCDEF',memberName:'test',pinCode:'1234',isCreating:false};
  await assert.rejects(p.joinOrCreateDorm(params),e=>e.code==='AUTH_REQUIRED');
  bad=false;await p.joinOrCreateDorm(params);
  assert.equal((await p.getDormDetails(id(1))).dorm.id,id(1));
  assert.deepEqual(await p.readMessages(id(1),id(2)),{items:[],unread:0});
  assert.ok(f.calls.every(c=>c.url.startsWith(url+'/v1/')));
});
