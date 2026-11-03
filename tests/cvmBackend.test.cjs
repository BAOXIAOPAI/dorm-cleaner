const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer, hash } = require('../backend/cvm/server.cjs');
const { rpcQuery, clientRpc, workerRpc, transaction } = require('../backend/cvm/rpc.cjs');
const { createDirectNotificationWorker } = require('../cloudbase/functions/notification-worker/worker.ts');
const {validateInput}=require('../backend/cvm/install-push.cjs');

test('CVM push provisioning rejects old provider keys, shell injection and extra environment variables',()=>{
  const input=`JPUSH_APP_KEY=c1c1c1c1c1c1c1c1c1c1c1c1\nJPUSH_MASTER_SECRET=${'c'.repeat(24)}\n`;
  assert.equal(validateInput(input),input);
  for(const invalid of [input.replace('c1c1c1c1c1c1c1c1c1c1c1c1','b2b2b2b2b2b2b2b2b2b2b2b2'),input+'EXTRA=unsafe\n',input.replace('c'.repeat(24),'$(touch /tmp/unsafe)'),input.repeat(2),null]){
    assert.throws(()=>validateInput(invalid));
  }
});

test('CVM RPC whitelist cannot execute worker RPCs, SQL identifiers or extra caller identity', () => {
  for (const name of ['maintain_notifications','set_push_delivery_enabled','__proto__','constructor','sync_dorm;select 1']) {
    assert.throws(() => rpcQuery(clientRpc,name,{}),/INVALID_RPC/);
  }
  assert.throws(() => rpcQuery(clientRpc,'sync_dorm',{ p_dorm_id:'x',p_member_id:'y',sub:'attacker' }),/INVALID_ARGS/);
  assert.throws(() => rpcQuery(clientRpc,'sync_dorm',{}),/INVALID_ARGS/);
  const q = rpcQuery(clientRpc,'join_or_create_dorm',{ p_dorm_name:"');drop table members;--",p_dorm_code:'',p_member_name:'x',p_pin:'1234',p_is_creating:true });
  assert.ok(!q.text.includes('drop table')); assert.equal(q.values[0],"');drop table members;--");
  assert.match(rpcQuery(workerRpc,'maintain_notifications',{}).text,/public.maintain_notifications/);
});

test('CVM transactions rollback and discard a broken connection exactly once', async () => {
  for (const brokenRollback of [false,true]) {
    const calls=[]; const released=[];
    const db={ query:async sql=>{ calls.push(sql); if (sql==='ROLLBACK' && brokenRollback) throw Error('broken'); },release:discard=>released.push(discard) };
    await assert.rejects(transaction({connect:async()=>db},async()=>{throw Error('failed');}),/failed/);
    assert.equal(calls.at(-1),'ROLLBACK'); assert.deepEqual(released,[brokenRollback ? true : undefined]);
  }
});

test('CVM HTTP authenticates opaque server tokens, keeps claims in the same transaction and redacts failures', async t => {
  const calls=[]; const logs=[];
  const db={ query:async(q,values)=>{
    calls.push({q,values});
    if (typeof q==='string' && q.includes('cvm_auth.authenticate')) return {rows:[{session:{subject:'server-subject',exp:2000000000}}]};
    if (q.text) return {rows:[{result:{ok:true}}]};
    return {rows:[]};
  },release:()=>calls.push({q:'release'}) };
  const pool={ connect:async()=>db, query:async()=>({rows:[{session:{expiresAt:'later'}}]}) };
  const server=createServer(pool,{log:v=>logs.push(v)});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url=`http://127.0.0.1:${server.address().port}`;
  const request=(path,body,token)=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
  const token='a'.repeat(43);
  assert.equal((await request('/v1/rpc/sync_dorm',{p_dorm_id:'x',p_member_id:'y'})).status,401);
  assert.equal(calls.length,0);
  const response=await request('/v1/rpc/sync_dorm',{p_dorm_id:'x',p_member_id:'y'},token);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true});
  const auth=calls.find(c=>String(c.q).includes('cvm_auth.authenticate'));
  assert.equal(auth.values[0],hash(token));
  const claims=calls.find(c=>String(c.q).includes('set_config'));
  assert.equal(JSON.parse(claims.values[0]).sub,'server-subject');
  assert.ok(calls.findIndex(c=>c.q==='SET LOCAL ROLE anon')<calls.findIndex(c=>c.q.text));
  assert.equal(calls.at(-2).q,'COMMIT'); assert.equal(calls.at(-1).q,'release');
  db.query=async()=>{ throw Object.assign(Error('secret PIN 1234 token private'),{code:'XX000'}); };
  const bad=await request('/v1/rpc/sync_dorm',{p_dorm_id:'x',p_member_id:'y'},token);
  assert.deepEqual(await bad.json(),{code:'UNAVAILABLE'});
  assert.ok(!logs.join('').includes('1234'));
});

test('CVM HTTP rejects malformed, oversized JSON and limits anonymous session creation', async t => {
  const pool={query:async()=>({rows:[{session:{expiresAt:'later'}}]})};
  const server=createServer(pool,{sessionsPerHour:1});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve)); t.after(()=>server.close());
  const url=`http://127.0.0.1:${server.address().port}`;
  const req=body=>fetch(url+'/v1/session',{method:'POST',headers:{'Content-Type':'application/json'},body});
  assert.equal((await req('null')).status,400);
  assert.equal((await req('{')).status,400);
  assert.equal((await req(JSON.stringify({x:'a'.repeat(66000)}))).status,413);
  assert.equal((await req('{}')).status,201);
  assert.equal((await req('{}')).status,429);
});

test('CVM direct notification runner maintains without CloudBase keys or provider traffic when disabled', async () => {
  const calls=[];
  const result=await createDirectNotificationWorker(()=>undefined,async name=>{
    calls.push(name);
    return name==='maintain_notifications'?{}:{enabled:false,mode:null,testRegistrationIds:[]};
  },async()=>{throw Error('Unexpected provider call');})();
  assert.equal(result.code,'DELIVERY_DISABLED');
  assert.deepEqual(calls,['maintain_notifications','get_notification_delivery_state']);
});

test('only the explicitly enabled local reverse proxy can supply an IP for limits', async t => {
  for (const trustLocalProxy of [false,true]) {
    const pool={query:async()=>({rows:[{session:{expiresAt:'later'}}]})};
    const server=createServer(pool,{sessionsPerHour:1,trustLocalProxy});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
    const url=`http://127.0.0.1:${server.address().port}/v1/session`;
    const post=ip=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Susu-Client-IP':ip,'X-Forwarded-For':'192.0.2.100'},body:'{}'});
    assert.equal((await post('192.0.2.1')).status,201);
    assert.equal((await post('192.0.2.2')).status,trustLocalProxy?201:429);
    assert.equal((await post('192.0.2.1')).status,429);
  }
});

const {createPump}=require('../backend/cvm/notification-daemon.cjs');
test('event push dispatcher coalesces concurrent wakes and drains full batches without overlapping sends',async()=>{
  let release,active=0,max=0,calls=0;
  const p=createPump(async()=>{
    max=Math.max(max,++active);calls++;
    if(calls===1)await new Promise(resolve=>{release=resolve;});
    active--;return {code:'BATCH_COMPLETED',claimed:calls===1?8:0};
  });
  const pending=p.wake();await new Promise(resolve=>setImmediate(resolve));await Promise.all([p.wake(),p.wake()]);release();await pending;
  assert.equal(max,1);assert.equal(calls,2);p.stop();await p.wake();assert.equal(calls,2);
});
