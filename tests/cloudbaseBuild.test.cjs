const test = require('node:test');
const assert = require('node:assert/strict');
const configure = require('../app.config.js');
const { verify } = require('../scripts/verify-cloudbase-push-build.cjs');

test('CloudBase verification installs separately while the normal preview package and version stay intact', () => {
  const before = { ...process.env };
  const base = { name: '苏宿', android: { package: 'com.dorm.cleaner', versionCode: 9 }, plugins: [] };
  try {
    delete process.env.EXPO_PUBLIC_CVM_TEST;
    process.env.DORM_ANDROID_PREVIEW = '1';
    delete process.env.EXPO_PUBLIC_CLOUDBASE_VERIFY;
    delete process.env.EXPO_PUBLIC_CLOUDBASE_BUSINESS;
    assert.equal(configure({ config: base }).android.package, 'com.dorm.cleaner.preview');
    assert.equal(configure({ config: base }).android.versionCode, 9);
    process.env.EXPO_PUBLIC_CLOUDBASE_VERIFY = '1';
    const verification = configure({ config: base });
    assert.equal(verification.android.package, 'com.dorm.cleaner.cloudbaseverify');
    assert.equal(verification.android.versionCode, 1);
    assert.equal(verification.name, '苏宿连接验证');
    process.env.EXPO_PUBLIC_CLOUDBASE_BUSINESS = '1';
    const business = configure({ config: base });
    assert.equal(business.android.package, verification.android.package);
    assert.equal(business.android.versionCode, 4);
    assert.equal(business.name, '苏宿云端体验');
    assert.equal(base.android.package, 'com.dorm.cleaner');
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
  }
});
test('push builds reject a wrong provider key, wrong package configuration and missing vendor configuration', () => {
  const publicPush = require('../config/cloudbase-push.public.json');
  const env = { EXPO_PUBLIC_CLOUDBASE_BUSINESS:'1',EXPO_PUBLIC_CLOUDBASE_VERIFY:'0',
    EXPO_PUBLIC_CLOUDBASE_ENV_ID:'susu-example-project',EXPO_PUBLIC_JPUSH_APP_KEY:publicPush.appKey,
    EXPO_PUBLIC_JPUSH_CHANNEL:publicPush.channel,JPUSH_HUAWEI_AGCONNECT_FILE:'config/huawei-cloudbase.public.json' };
  assert.equal(verify(env).packageName,'com.dorm.cleaner.cloudbaseverify');
  for(const patch of [{EXPO_PUBLIC_JPUSH_APP_KEY:'a'.repeat(24)},{JPUSH_HUAWEI_AGCONNECT_FILE:'config/huawei-push.public.json'},
    {JPUSH_HUAWEI_AGCONNECT_FILE:''},{EXPO_PUBLIC_CLOUDBASE_BUSINESS:'0'}]) assert.throws(()=>verify({...env,...patch}));
});
