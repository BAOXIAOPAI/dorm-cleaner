const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const configure=require('../app.config.js');
const tls=require('../plugins/withCvmTestTls.js');
test('CVM APK installs as a third independent package and refuses old provider/push flags',()=>{
  const before={...process.env};
  try {
    for(const k of Object.keys(process.env))if(k.startsWith('EXPO_PUBLIC_')||k==='DORM_ANDROID_PREVIEW')delete process.env[k];
    process.env.EXPO_PUBLIC_CVM_TEST='1';process.env.EXPO_PUBLIC_CVM_API_URL='https://192.0.2.10';
    const base={name:'苏宿',android:{package:'com.dorm.cleaner',versionCode:10},plugins:[]};
    const config=configure({config:base});
    assert.equal(config.android.package,'com.dorm.cleaner.cvmtest');assert.equal(config.android.versionCode,2);assert.equal(config.version,'0.3.8');
    assert.equal(config.name,'苏宿 CVM 测试');assert.ok(config.plugins.includes('./plugins/withCvmTestTls'));
    assert.equal(base.android.package,'com.dorm.cleaner');
    for(const name of ['EXPO_PUBLIC_CLOUDBASE_BUSINESS','EXPO_PUBLIC_CLOUDBASE_VERIFY','DORM_ANDROID_PREVIEW','EXPO_PUBLIC_SUPABASE_URL','EXPO_PUBLIC_JPUSH_APP_KEY']) {
      process.env[name]='1';assert.throws(()=>configure({config:base}),/isolated/);delete process.env[name];
    }
    process.env.EXPO_PUBLIC_JPUSH_APP_KEY=require('../config/cvm-push.public.json').appKey;
    assert.equal(configure({config:base}).android.package,'com.dorm.cleaner.cvmtest');
    const huawei=require('../config/huawei-cvm.public.json');
    assert.equal(huawei.client.app_id,'100000001');assert.equal(huawei.client.package_name,'com.dorm.cleaner.cvmtest');
    assert.equal(configure({config:base}).plugins.find(p=>Array.isArray(p)&&p[0]==='./plugins/withJPush')[1].huawei.agconnectFile,'./config/huawei-cvm.public.json');
    process.env.EXPO_PUBLIC_JPUSH_APP_KEY=require('../config/cloudbase-push.public.json').appKey;
    assert.throws(()=>configure({config:base}),/isolated/);delete process.env.EXPO_PUBLIC_JPUSH_APP_KEY;
    delete process.env.EXPO_PUBLIC_CVM_TEST;
    process.env.EXPO_PUBLIC_CLOUDBASE_BUSINESS='1';
    const old=configure({config:base});assert.equal(old.android.package,'com.dorm.cleaner.cloudbaseverify');assert.equal(old.android.versionCode,4);
    assert.ok(!old.plugins.includes('./plugins/withCvmTestTls'));
  }finally{for(const k of Object.keys(process.env))if(!(k in before))delete process.env[k];Object.assign(process.env,before);}
});
test('CVM CA trust is restricted to the dedicated package and host; cleartext remains disabled',()=>{
  const pem=fs.readFileSync('config/cvm-test-ca.pem','utf8');
  assert.match(tls.validate({android:{package:tls.PACKAGE}},pem),/^[A-F0-9:]+$/);
  for(const pkg of ['com.dorm.cleaner.preview','com.dorm.cleaner.cloudbaseverify'])assert.throws(()=>tls.validate({android:{package:pkg}},pem));
  assert.throws(()=>tls.validate({android:{package:tls.PACKAGE}},'invalid'));
  const xml=tls.networkConfig();assert.ok(xml.includes('<domain includeSubdomains="false">192.0.2.10</domain>'));
  assert.ok(!xml.includes('cleartextTrafficPermitted="true"'));assert.ok(!xml.includes('src="user"'));assert.ok(!xml.includes('<debug-overrides>'));
});
