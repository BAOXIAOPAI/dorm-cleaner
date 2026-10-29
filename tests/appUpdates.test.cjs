const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAndroidRelease, canUpgrade } = require('../src/utils/appUpdates.ts');
const release = { schemaVersion: 1, channel: 'android-preview', packageName: 'com.dorm.cleaner.preview', versionName: '0.3.3', versionCode: 6, apkUrl: 'https://github.com/BAOXIAOPAI/susu-downloads/releases/download/v0.3.3-preview.1/susu.apk', sha256: 'a'.repeat(64), sizeBytes: 60000000, minSdk: 24, notes: ['更新'], revoked: false };
const installed = { packageName: release.packageName, versionCode: 5, sdk: 34 };
test('upgrade only same-package newer supported non-revoked APKs', () => {
  assert.equal(canUpgrade(parseAndroidRelease(release), installed), true);
  for (const r of [{ ...release, revoked: true }, { ...release, versionCode: 5 }, { ...release, versionCode: 4 }, { ...release, minSdk: 35 }]) assert.equal(canUpgrade(r, installed), false);
  assert.equal(canUpgrade(release, { ...installed, packageName: 'com.dorm.cleaner' }), false);
  assert.equal(canUpgrade(release, { ...installed, versionCode: 0 }), false);
});
test('reject invalid or redirected release metadata', () => {
  for (const value of [null, {}, { ...release, apkUrl: 'http://github.com/a.apk' }, { ...release, apkUrl: release.apkUrl + '?redirect=evil' }, { ...release, apkUrl: release.apkUrl.replace('github.com/', 'github.com.evil/') }, { ...release, versionCode: 6.5 }, { ...release, revoked: 'false' }, { ...release, notes: [null] }, { ...release, sha256: 'bad' }]) assert.throws(() => parseAndroidRelease(value));
});
