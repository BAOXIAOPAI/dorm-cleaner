const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { canUpgrade } = require('../src/utils/appUpdates.ts');

function runtime(constants, os = 'android') {
  const file = require.resolve('../src/utils/appRuntime.ts');
  delete require.cache[file];
  const load = Module._load;
  Module._load = function (name, parent, main) {
    if (parent?.filename === file) {
      if (name === 'expo-constants') return constants;
      if (name === 'react-native') return { Platform: { OS: os, Version: os === 'ios' ? '18.0' : 31 } };
    }
    return load.call(this, name, parent, main);
  };
  try { return require(file).appRuntime; }
  finally { Module._load = load; delete require.cache[file]; }
}

test('SDK 52 Android config provides diagnostics and upgrade comparison when nativeBuildVersion is absent', () => {
  const info = runtime({ expoConfig: { version: '0.3.4', android: { versionCode: 7 } } });
  assert.deepEqual(info, { appVersion: '0.3.4', buildVersion: '7', platform: 'android', osVersion: '31' });
  const installed = { packageName: 'com.dorm.cleaner.preview', versionCode: Number(info.buildVersion), sdk: 31 };
  const next = { packageName: installed.packageName, versionCode: 8, minSdk: 24, revoked: false };
  assert.equal(canUpgrade(next, installed), true);
  assert.equal(canUpgrade({ ...next, versionCode: 7 }, installed), false);
});

test('native installed build takes precedence over the manifest; iOS and web use their own metadata', () => {
  const constants = { platform: { android: { versionCode: 7 }, ios: { buildNumber: '6' } }, expoConfig: { version: '0.3.4', android: { versionCode: 8 }, ios: { buildNumber: '9' } } };
  assert.equal(runtime(constants).buildVersion, '7');
  assert.equal(runtime(constants, 'ios').buildVersion, '6');
  assert.equal(runtime({ expoConfig: constants.expoConfig }, 'ios').buildVersion, '9');
  assert.equal(runtime(constants, 'web').buildVersion, null);
});

test('missing or unsafe runtime metadata stays unknown instead of inventing a build', () => {
  assert.equal(runtime({}).buildVersion, null);
  const info = runtime({ expoConfig: { version: 'PIN=654321', android: { versionCode: 'private-token' } } });
  assert.equal(info.appVersion, '0.0.0'); assert.equal(info.buildVersion, null);
  assert.equal(canUpgrade({ packageName: 'com.dorm.cleaner.preview', versionCode: 8, minSdk: 24, revoked: false }, { packageName: 'com.dorm.cleaner.preview', versionCode: Number(info.buildVersion), sdk: 31 }), false);
});
