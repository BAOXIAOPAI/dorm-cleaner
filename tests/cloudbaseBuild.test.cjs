const test = require('node:test');
const assert = require('node:assert/strict');
const configure = require('../app.config.js');

test('CloudBase verification installs separately while the normal preview package and version stay intact', () => {
  const before = { ...process.env };
  const base = { name: '苏宿', android: { package: 'com.dorm.cleaner', versionCode: 9 }, plugins: [] };
  try {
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
    assert.equal(business.android.versionCode, 3);
    assert.equal(business.name, '苏宿云端体验');
    assert.equal(base.android.package, 'com.dorm.cleaner');
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    Object.assign(process.env, before);
  }
});
