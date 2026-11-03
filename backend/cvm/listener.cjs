// A dedicated PG connection; always re-LISTEN after reconnect. No business payload logging.
function listenDatabase(Client,channels,onNotification,onDisconnect=()=>{},options={}) {
  let client=null,timer=null,stopped=false,attempt=0;
  async function connect(){
    if(stopped)return;
    const next=new Client({connectionTimeoutMillis:3000,application_name:options.name||'susu-events'});client=next;
    let lost=false;
    const fail=()=>{
      if(lost||stopped)return;lost=true;client=null;onDisconnect();
      void next.end().catch(()=>{});
      timer=setTimeout(connect,Math.min(30000,1000*2**Math.min(5,attempt++)));timer.unref();
    };
    next.on('error',fail);next.on('end',fail);
    next.on('notification',m=>{if(!lost&&!stopped&&channels.includes(m.channel))onNotification(m.channel,m.payload);});
    try{await next.connect();if(stopped){await next.end();return;}for(const channel of channels){
      if(!/^[a-z_]+$/.test(channel))throw Error('Invalid internal channel');
      await next.query(`LISTEN ${channel}`);
    }attempt=0;options.onReady?.();}catch{fail();}
  }
  void connect();
  return async()=>{stopped=true;if(timer)clearTimeout(timer);if(client)await client.end().catch(()=>{});};
}
module.exports={listenDatabase};
