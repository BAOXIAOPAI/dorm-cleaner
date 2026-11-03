// Root-only local provisioning. Pass the approved new credentials over SSH stdin,
// never command-line arguments, journal, Git or an HTTP endpoint.
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
function validateInput(text){
  if(typeof text!=='string'||Buffer.byteLength(text)>512)throw Error('Invalid credential input');
  const match=/^JPUSH_APP_KEY=([a-f0-9]{24})\nJPUSH_MASTER_SECRET=([a-f0-9]{24,64})\n$/i.exec(text);
  if(!match||match[1]!=='c1c1c1c1c1c1c1c1c1c1c1c1')throw Error('Expected the independent CVM push application');
  return text;
}
async function main(){
  if(process.getuid()!==0)throw Error('Root required');
  const chunks=[];let size=0;
  for await(const chunk of process.stdin){size+=chunk.length;if(size>512)throw Error('Invalid credential input');chunks.push(chunk);}
  const text=validateInput(Buffer.concat(chunks).toString('utf8'));
  const directory='/etc/susu-cvm',target=directory+'/push.env';
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  // Do not silently replace another operator's existing credential configuration.
  if(fs.existsSync(target))throw Error('Existing credentials require explicit rotation');
  const temporary=directory+'/.push-'+randomBytes(8).toString('hex');
  let installed=false;
  try{
    fs.writeFileSync(temporary,text,{mode:0o600,flag:'wx'});
    fs.linkSync(temporary,target);installed=true;fs.unlinkSync(temporary);
    execFileSync('/usr/bin/systemctl',['start','susu-cvm-provider-check.service'],{stdio:'ignore'});
    execFileSync('/usr/bin/systemctl',['restart','susu-cvm-push.service'],{stdio:'ignore'});
    console.log('{"event":"push_credentials_installed_and_validated"}');
  }catch(error){
    if(fs.existsSync(temporary))fs.unlinkSync(temporary);
    // A failed preflight must not leave an unvalidated configuration active.
    if(installed&&fs.existsSync(target))fs.unlinkSync(target);
    throw error;
  }
}
if(require.main===module)main().catch(()=>{console.error('{"event":"push_provision_failed"}');process.exitCode=1;});
module.exports={validateInput};
