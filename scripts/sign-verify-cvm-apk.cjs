// Sign only the standalone CVM package. Existing preview/cloudbase APKs are inputs never outputs.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const run=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',maxBuffer:40*1024*1024});
function sign(directory,commit) {
  assert.match(commit,/^[a-f0-9]{40}$/);
  const input=path.resolve(directory),meta=JSON.parse(fs.readFileSync(path.join(input,'BUILD.json'),'utf8'));
  assert.equal(meta.commit,commit);assert.equal(meta.package,'com.dorm.cleaner.cvmtest');assert.equal(meta.versionCode,2);
  assert.equal(meta.versionName,'0.3.8');assert.equal(meta.mode,'standalone-cvm-test');
  const name='susu-0.3.8-cvm-test.apk',apk=path.join(input,name);
  const inputSha=digest(fs.readFileSync(apk));assert.equal(meta.sha256,inputSha);
  assert.equal(fs.readFileSync(path.join(input,'SHA256SUMS'),'utf8').trim(),`${inputSha}  ${name}`);
  const badging=fs.readFileSync(path.join(input,'PACKAGE.txt'),'utf8');
  for(const value of ["name='com.dorm.cleaner.cvmtest'","versionCode='2'","versionName='0.3.8'",'苏宿 CVM 测试','launchable-activity:'])assert.ok(badging.includes(value),value);
  run('/usr/bin/unzip',['-tq',apk]);
  // AAPT optimizes resource file names (e.g. res/Sj.pem), while keeping IDs.
  const publicCa=fs.readFileSync(path.join(root,'config/cvm-test-ca.pem'));
  const caEntries=run('/usr/bin/unzip',['-Z','-1',apk]).trim().split('\n').filter(n=>n.startsWith('res/')&&n.endsWith('.pem'))
    .filter(n=>execFileSync('/usr/bin/unzip',['-p',apk,n]).equals(publicCa));
  assert.equal(caEntries.length,1,'Exactly one copy of the intended CA is required');
  const caEntry=caEntries[0];
  const bundle=execFileSync('/usr/bin/unzip',['-p',apk,'assets/index.android.bundle'],{maxBuffer:40*1024*1024});
  assert.ok(bundle.includes(Buffer.from('https://192.0.2.10')),'Missing CVM route');
  assert.ok(bundle.includes(Buffer.from('wss://192.0.2.10/v1/realtime')),'Missing realtime route');
  assert.ok(bundle.includes(Buffer.from(require('../config/cvm-push.public.json').appKey)),'Missing CVM push app');
  assert.ok(!bundle.includes(Buffer.from(require('../config/cloudbase-push.public.json').appKey)),'Old push app in CVM APK');
  assert.ok(!bundle.includes(Buffer.from('susu-example-project')),'Old environment in CVM APK');
  const oldEnv=fs.existsSync(path.join(root,'.env.local'))?fs.readFileSync(path.join(root,'.env.local'),'utf8'):'';
  const oldUrl=oldEnv.match(/^EXPO_PUBLIC_SUPABASE_URL=(.*)$/m)?.[1]?.replace(/^['"]|['"]$/g,'');
  if(oldUrl)assert.ok(!bundle.includes(Buffer.from(oldUrl)),'Old Supabase route in CVM APK');
  // Reuse the established project key locally, never upload its material.
  const keystore=path.join(root,'.android-signing/preview.keystore'),password=path.join(root,'.android-signing/password.txt');
  assert.ok(fs.existsSync(keystore)&&fs.existsSync(password),'Existing signing material required; refuse key rotation');
  const signer=path.join(root,'dist/build-cache/0.3.6-artifact/susu-android-unsigned-0.3.6-179f675/apksigner.jar');
  assert.ok(fs.existsSync(signer),'Previously verified Android signing tool required');
  const out=path.join(root,'dist/cvm-phone-release-0.3.8');fs.mkdirSync(out,{recursive:true});
  const signed=path.join(out,name);assert.notEqual(signed,apk);
  run('/usr/bin/java',['-jar',signer,'sign','--ks',keystore,'--ks-key-alias','hezhu-preview','--ks-pass',`file:${password}`,'--out',signed,apk]);
  const signature=run('/usr/bin/java',['-jar',signer,'verify','--verbose','--print-certs',signed]);
  assert.ok(signature.includes('Verified using v2 scheme (APK Signature Scheme v2): true'));
  const cert=/Signer #1 certificate SHA-256 digest: ([a-f0-9]{64})/.exec(signature)?.[1];assert.ok(cert);
  assert.equal(cert,'EXAMPLE_SIGNING_FINGERPRINT','Must retain the installed CVM signing certificate');
  run('/usr/bin/unzip',['-tq',signed]);
  for(const entry of ['AndroidManifest.xml','resources.arsc','assets/index.android.bundle',caEntry]) {
    assert.deepEqual(execFileSync('/usr/bin/unzip',['-p',signed,entry],{maxBuffer:40*1024*1024}),execFileSync('/usr/bin/unzip',['-p',apk,entry],{maxBuffer:40*1024*1024}),'Signing altered tested payload: '+entry);
  }
  const bytes=fs.readFileSync(signed),sha256=digest(bytes);
  const result={...meta,sha256,inputSha256:inputSha,bytes:bytes.length,certificateSha256:cert,signatureV2:true,testedPayloadUnchanged:true,endpoint:'https://192.0.2.10',oldPackagesPreserved:true};
  fs.writeFileSync(path.join(out,'BUILD.json'),JSON.stringify(result,null,2)+'\n');
  fs.writeFileSync(path.join(out,'SHA256SUMS'),`${sha256}  ${name}\n`);
  fs.writeFileSync(path.join(out,'SIGNATURE.txt'),signature);
  fs.copyFileSync(path.join(input,'PACKAGE.txt'),path.join(out,'PACKAGE.txt'));
  console.log(JSON.stringify(result,null,2));
}
if(require.main===module)sign(process.argv[2],process.argv[3]);
module.exports={sign};
