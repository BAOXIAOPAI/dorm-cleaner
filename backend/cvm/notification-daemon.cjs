// One process owns dispatch. PG hints wake it immediately; the timer recovers
// retries, missed hints and due polls. Leases/CIDs preserve existing idempotency.
function createPump(run,log=()=>{}) {
  let busy=false,pending=false,stopped=false;
  async function wake(){
    if(stopped)return;
    pending=true;if(busy)return;busy=true;
    try{
      let batches=0;
      while(pending&&!stopped&&batches++<8){
        pending=false;
        try{const result=await run();
          if(result.code==='BATCH_COMPLETED'&&result.claimed)log(result);
          if(result.claimed===8)pending=true;
        }catch{log({event:'notification_batch_failed'});break;}
      }
    }finally{busy=false;}
  }
  return {wake,stop(){stopped=true;},get busy(){return busy;}};
}
if(require.main===module){
  const {Pool,Client}=require('pg');
  const {listenDatabase}=require('./listener.cjs');
  const {workerRpc,rpcQuery,transaction}=require('./rpc.cjs');
  const {createDirectNotificationWorker}=require('./worker.cjs');
  const pool=new Pool({max:4,connectionTimeoutMillis:3000,idleTimeoutMillis:10000,application_name:'susu-push'});
  pool.on('error',()=>console.error('{"event":"push_pool_error"}'));
  const rpc=(name,args)=>transaction(pool,async db=>{
    await db.query('SET LOCAL ROLE service_role');
    return(await db.query(rpcQuery(workerRpc,name,args))).rows[0].result;
  });
  const run=createDirectNotificationWorker(key=>process.env[key],rpc);
  let lastPrune=0;
  const pump=createPump(async()=>{
    if(Date.now()-lastPrune>3600000){await pool.query('SELECT cvm_auth.prune_sessions()');lastPrune=Date.now();}
    return run();
  },result=>console.log(JSON.stringify(result)));
  const stopListener=listenDatabase(Client,['susu_push_ready'],()=>void pump.wake(),()=>{}, {name:'susu-push-events',onReady:()=>void pump.wake()});
  const timer=setInterval(()=>void pump.wake(),15000);
  void pump.wake();
  let stopping=false;
  async function stop(){
    if(stopping)return;stopping=true;clearInterval(timer);pump.stop();await stopListener();
    // Finish an in-flight leased batch before exiting; systemd bounds shutdown.
    while(pump.busy)await new Promise(resolve=>setTimeout(resolve,100));
    await pool.end();
  }
  process.on('SIGTERM',()=>void stop());process.on('SIGINT',()=>void stop());
}
module.exports={createPump};
