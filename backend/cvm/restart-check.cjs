const fs=require('node:fs');
const assert=require('node:assert/strict');
const stateFile='/tmp/susu-cvm-restart-fixture.json';
async function post(path,body,token) {
  const r=await fetch('http://127.0.0.1:8787'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
  assert.ok(r.ok);return r.json();
}
(async()=>{
  if(process.argv[2]==='before') {
    const s=await post('/v1/session',{});
    const identity=await post('/v1/rpc/join_or_create_dorm',{p_dorm_name:'CVM restart synthetic',p_dorm_code:'',p_member_name:'test',p_pin:'5918',p_is_creating:true},s.token);
    fs.writeFileSync(stateFile,JSON.stringify({token:s.token,...identity}),{mode:0o600,flag:'wx'});
    console.log('{"fixtureSaved":true}');
  } else if(process.argv[2]==='after') {
    const s=JSON.parse(fs.readFileSync(stateFile,'utf8'));
    const identity=await post('/v1/rpc/restore_member_session',{p_dorm_id:s.dorm.id,p_member_id:s.member.id},s.token);
    assert.equal(identity.dorm.id,s.dorm.id);assert.equal(identity.member.id,s.member.id);
    fs.unlinkSync(stateFile);console.log('{"restartRestored":true}');
  } else throw Error('Requires before/after');
})().catch(()=>{console.error('{"ok":false,"code":"RESTART_CHECK_FAILED"}');process.exitCode=1;});
