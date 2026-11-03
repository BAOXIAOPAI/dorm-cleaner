const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAndroidRelease, canUpgrade, fetchAndroidRelease } = require('../src/utils/appUpdates.ts');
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
test('CloudBase releases stay on their own package and cannot replace the original preview', () => {
  const cloud = {...release,packageName:'com.dorm.cleaner.cloudbaseverify',versionName:'0.3.7',versionCode:4};
  assert.throws(()=>parseAndroidRelease(cloud));
  assert.equal(parseAndroidRelease(cloud,cloud.packageName).versionName,'0.3.7');
  assert.throws(()=>parseAndroidRelease(release,cloud.packageName));
  assert.throws(()=>parseAndroidRelease({...cloud,packageName:'com.dorm.cleaner'},'com.dorm.cleaner'));
  assert.equal(canUpgrade(cloud,{packageName:cloud.packageName,versionCode:3,sdk:34}),true);
  assert.equal(canUpgrade(cloud,installed),false);
});
test('update requests select the matching manifest and reject unknown packages before network access', async () => {
  const previous=global.fetch, urls=[];
  global.fetch=async url=>{
    urls.push(url);
    return new Response(JSON.stringify(url.includes('/cvm/')?{...release,packageName:'com.dorm.cleaner.cvmtest'}:url.includes('/cloudbase/')?{...release,packageName:'com.dorm.cleaner.cloudbaseverify'}:release));
  };
  try {
    await fetchAndroidRelease(); await fetchAndroidRelease('com.dorm.cleaner.cloudbaseverify');await fetchAndroidRelease('com.dorm.cleaner.cvmtest');
    assert.deepEqual(urls,['https://baoxiaopai.github.io/susu-downloads/latest.json','https://baoxiaopai.github.io/susu-downloads/cloudbase/latest.json','https://baoxiaopai.github.io/susu-downloads/cvm/latest.json']);
    await assert.rejects(fetchAndroidRelease('com.other.app'));
    assert.equal(urls.length,3);
  } finally {global.fetch=previous;}
});
