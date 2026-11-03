// Bounded synthetic acceptance, not a saturation benchmark. Fresh isolated trial only.
const assert = require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const base='http://127.0.0.1:8787';
const times=[];
async function post(path,body,token) {
  const at=performance.now();
  const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const value=await r.json();times.push(performance.now()-at);assert.ok(r.ok,`HTTP ${r.status}: ${value?.code}`);return value;
}
(async()=>{
  const clients=[];
  for(let i=0;i<8;i++) {
    const s=await post('/v1/session',{});
    const identity=await post('/v1/rpc/join_or_create_dorm',{p_dorm_name:'CVM load synthetic',p_dorm_code:'',p_member_name:'test',p_pin:'5918',p_is_creating:true},s.token);
    clients.push({token:s.token,...identity});
  }
  await Promise.all(clients.map(async c=>{
    for(let i=0;i<20;i++) {
      const s=await post('/v1/rpc/sync_dorm',{p_dorm_id:c.dorm.id,p_member_id:c.member.id},c.token);
      assert.equal(s.details.dorm.id,c.dorm.id);
    }
  }));
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({ok:true,clients:8,syncRequests:160,totalRequests:times.length,p95Ms:Math.round(times[Math.floor(times.length*.95)]),maxMs:Math.round(times.at(-1))}));
})().catch(e=>{console.error(JSON.stringify({ok:false,error:e.message}));process.exitCode=1;});
