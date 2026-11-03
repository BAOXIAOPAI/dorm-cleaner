// Administrator-only regression. Refuse the live beta database.
const assert=require('node:assert/strict');
const {Client}=require('pg');
const {listenDatabase}=require('./listener.cjs');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const db=new Client();let stop;
async function until(predicate){for(let i=0;i<100;i++){if(predicate())return;await sleep(50);}throw Error('PG event timeout');}
async function main(){
  await db.connect();
  assert.equal((await db.query('SELECT current_database() AS db')).rows[0].db,'susu_cvm_ci','Only disposable CI database');
  const hints=[];let ready=0,lost=0;
  stop=listenDatabase(Client,['susu_dorm_events'],(_c,payload)=>hints.push(payload),()=>lost++,{name:'susu-event-regression',onReady:()=>ready++});
  await until(()=>ready===1);
  await db.query('BEGIN');
  const did=(await db.query("INSERT INTO public.dorm_groups(name,code) VALUES('Event rollback','EVNT01') RETURNING id")).rows[0].id;
  await sleep(100);assert.equal(hints.length,0,'uncommitted mutation is invisible');
  await db.query('ROLLBACK');await sleep(100);assert.equal(hints.length,0,'rollback sends no event');
  await db.query('BEGIN');
  await db.query("INSERT INTO public.dorm_groups(id,name,code) VALUES($1,'Event commit','EVNT01')",[did]);
  await db.query("UPDATE public.dorm_groups SET name='Event second update' WHERE id=$1",[did]);
  await db.query('COMMIT');await until(()=>hints.length>0);assert.deepEqual(hints,[did],'one hint per dorm per transaction');
  // Explicitly kill only this regression listener; verify automatic re-LISTEN.
  await db.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name='susu-event-regression' AND datname=current_database()");
  await until(()=>lost===1&&ready===2);
  await db.query("UPDATE public.dorm_groups SET name='After reconnect' WHERE id=$1",[did]);
  await until(()=>hints.length===2);
  assert.deepEqual(hints,[did,did]);
  await db.query("DELETE FROM public.dorm_groups WHERE id=$1",[did]);
  console.log(JSON.stringify({ok:true,checks:['commit only','rollback suppression','transaction coalescing','PG disconnect detection','LISTEN reconnect']}));
}
main().catch(error=>{console.error(JSON.stringify({ok:false,error:error.message}));process.exitCode=1;}).finally(async()=>{if(stop)await stop();await db.end();});
