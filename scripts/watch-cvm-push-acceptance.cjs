// Keep administrative credentials on the operator's Mac. CI only contains its
// own synthetic user and real SDK registration; only that exact device is allowed.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const fixture=process.argv[2];
if(!/^CVMPhone\d+R\d+$/.test(fixture||''))throw Error('Exact CI fixture name required');
const root=path.resolve(__dirname,'..');
const args=['-T','-i',process.env.SUSU_SSH_KEY_FILE || (()=>{throw Error('Set SUSU_SSH_KEY_FILE');})(),'-o','IdentitiesOnly=yes','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+path.join(root,'config/cvm.known_hosts'),
  'deploy-user@192.0.2.10',`sudo -n -u postgres psql -X -qAt -v ON_ERROR_STOP=1 -v fixture_dorm=${fixture} -d susu_cvm_test`];
const sql=fs.readFileSync(path.join(root,'scripts/prepare-cvm-push-acceptance.sql'),'utf8');
(async()=>{
  for(let i=0;i<180;i++){
    const result=execFileSync('ssh',args,{input:sql,encoding:'utf8',timeout:20000}).trim();
    if(result==='t'){console.log(JSON.stringify({testDeviceAllowed:true,fixture}));return;}
    if(result!=='f')throw Error('Unexpected test setup response');
    await new Promise(resolve=>setTimeout(resolve,5000));
  }
  throw Error('Synthetic SDK registration did not appear');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
