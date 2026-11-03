const {WebSocketServer,WebSocket}=require('ws');
const {createHash}=require('node:crypto');
const {isIP}=require('node:net');
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);

// The socket sends invalidation hints only. Every actual snapshot uses normal RPC authorization.
function attachRealtime(server,pool,options={}) {
  const wss=new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false});
  const peers=new Map();
  const authorize=async p=>(await pool.query('SELECT cvm_auth.authorize_realtime($1,$2,$3) AS allowed',[p.hash,p.dormId,p.memberId])).rows[0].allowed===true;
  const close=(ws,code=4001)=>{if(ws.readyState===WebSocket.OPEN)ws.close(code);};
  const send=ws=>{if(ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<4096)ws.send('{"type":"change"}');else close(ws,1013);};
  server.on('upgrade',(req,socket,head)=>{
    socket.on('error',()=>{});
    if(req.url!=='/v1/realtime'||wss.clients.size>=32) {socket.destroy();return;}
    const forwarded=req.headers['x-susu-client-ip'];
    const ip=options.trustLocalProxy&&req.socket.remoteAddress==='127.0.0.1'&&typeof forwarded==='string'&&isIP(forwarded)?forwarded:req.socket.remoteAddress;
    if([...peers.values()].filter(p=>p.ip===ip).length>=16){socket.destroy();return;}
    wss.handleUpgrade(req,socket,head,ws=>{
      const peer={ip,alive:true,hash:null,dormId:null,memberId:null,authenticating:false,authorized:false};peers.set(ws,peer);
      const timeout=setTimeout(()=>close(ws,4001),5000);timeout.unref();
      ws.on('error',()=>{});
      ws.on('pong',()=>{peer.alive=true;});
      ws.on('close',()=>{clearTimeout(timeout);peers.delete(ws);});
      ws.on('message',async(raw,binary)=>{
        if(binary||peer.hash||peer.authenticating){close(ws,1008);return;}
        peer.authenticating=true;
        try {
          const m=JSON.parse(raw.toString());
          if(m.type!=='subscribe'||typeof m.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(m.token)||!uuid(m.dormId)||!uuid(m.memberId))throw Error('AUTH');
          peer.hash=createHash('sha256').update(m.token).digest('hex');peer.dormId=m.dormId;peer.memberId=m.memberId;
          if([...peers.values()].filter(p=>p.hash===peer.hash).length>2||!await authorize(peer)){close(ws);return;}
          clearTimeout(timeout);
          peer.authorized=true;
          if(ws.readyState===WebSocket.OPEN)ws.send('{"type":"ready"}');
        }catch{close(ws);}
      });
    });
  });
  const heartbeat=setInterval(()=>{
    for(const [ws,p]of peers){
      if(!p.alive){ws.terminate();continue;}p.alive=false;
      if(p.authorized)void authorize(p).then(ok=>{if(!ok)close(ws);else if(ws.readyState===WebSocket.OPEN)ws.ping();}).catch(()=>close(ws,1013));
    }
  },options.heartbeatMs||25000);heartbeat.unref();
  let notifying=false;const pending=new Set();
  async function drain(){
    if(notifying)return;notifying=true;
    try{while(pending.size){const ids=new Set(pending);pending.clear();
      await Promise.all([...peers].filter(([,p])=>p.authorized&&ids.has(p.dormId)).map(async([ws,p])=>{
        try{if(await authorize(p))send(ws);else close(ws);}catch{close(ws,1013);}
      }));
    }}finally{notifying=false;}
  }
  return {
    changed(dormId){if(uuid(dormId)){pending.add(dormId);void drain();}},
    disconnected(){for(const ws of peers.keys())close(ws,1012);},
    close(){clearInterval(heartbeat);for(const ws of peers.keys())ws.terminate();wss.close();},
  };
}
module.exports={attachRealtime};
