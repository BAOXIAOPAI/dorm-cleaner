const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { applyAppGradle, applyProjectGradle, normalizeOptions, removeOptionalPermissions, applyMainApplication, configureClickReceiver } = require('../plugins/withJPush.js');
const app = "apply plugin: 'com.android.application'\nandroid {\n defaultConfig {\n  applicationId 'com.dorm.cleaner.preview'\n  manifestPlaceholders = [existing: 'keep']\n }\n}\ndependencies {\n implementation('com.facebook.react:react-android')\n}\n";
const project = 'buildscript { repositories { google(); mavenCentral() } }\nallprojects { repositories { mavenCentral() } }\n';
const configured = { appKey: 'a'.repeat(24), honor: { appId: '12345' }, vivo: { appId: '456', appKey: 'vivo_key' }, huawei: { agconnectFile: './native-config/agconnect-services.json' } };
test('unconfigured JPush builds with empty placeholders and preserves existing config', () => {
  const result = applyAppGradle(app, {});
  assert.match(result, /JPUSH_APPKEY: ''/);
  assert.match(result, /existing: 'keep'/);
  assert.match(result, /manifestPlaceholders \+=/);
  assert.doesNotMatch(result, /sdk.plugin/);
  assert.equal(applyAppGradle(result, {}), result);
});
test('vendor config is version-pinned, idempotent and can be removed', () => {
  const a = applyAppGradle(app, configured);
  assert.equal(applyAppGradle(a, configured), a);
  assert.equal((a.match(/sdk.plugin:honor:6.3.0/g) || []).length, 1);
  assert.match(a, /com.huawei.agconnect/);
  const p = applyProjectGradle(project, configured);
  assert.equal(applyProjectGradle(p, configured), p);
  assert.match(p, /agcp:1.9.1.301/);
  assert.match(p, /developer.hihonor.com/);
  const removed = applyAppGradle(a, {});
  assert.doesNotMatch(removed, /HONOR_APPID|VIVO_APPKEY|sdk.plugin|apply plugin: 'com.huawei.agconnect'/);
});
test('bad keys and unknown templates fail instead of producing an unsafe binary', () => {
  assert.throws(() => normalizeOptions({ appKey: 'fake-key' }));
  assert.throws(() => normalizeOptions({ appKey: 'a'.repeat(24), channel: "bad'\nchannel" }));
  assert.throws(() => normalizeOptions({ vivo: { appId: '1', appKey: 'x' } }));
  assert.throws(() => applyAppGradle('android {}', {}));
  assert.throws(() => applyProjectGradle('plugins {}', configured));
});
test('optional device-data permissions are removed while core permissions survive', () => {
  const m = { $: {}, 'uses-permission': [{ $: { 'android:name': 'android.permission.READ_PHONE_STATE' } }, { $: { 'android:name': 'android.permission.INTERNET' } }] };
  removeOptionalPermissions(m); removeOptionalPermissions(m);
  assert.equal(m['uses-permission'].filter(p => p.$['android:name'] === 'android.permission.READ_PHONE_STATE').length, 1);
  assert.equal(m['uses-permission'].find(p => p.$['android:name'] === 'android.permission.READ_PHONE_STATE').$['tools:node'], 'remove');
  assert.equal(m['uses-permission'].find(p => p.$['android:name'] === 'android.permission.INTERNET').$['tools:node'], undefined);
});
test('the buffered click bridge registers once and keeps exactly one SDK message receiver', () => {
  const kotlin = 'override fun getPackages(): List<ReactPackage> = PackageList(this).packages.apply { /* existing package */ }';
  const kt = applyMainApplication(kotlin, 'kt');
  assert.equal(applyMainApplication(kt, 'kt'), kt);
  assert.match(kt, /existing package/);
  const java = 'List<ReactPackage> packages = new PackageList(this).getPackages(); return packages;';
  const j = applyMainApplication(java, 'java');
  assert.equal(applyMainApplication(j, 'java'), j);
  assert.match(j, /packages\.add\(new com\.susu\.push\.SusuPushPackage\(\)\)/);
  assert.throws(() => applyMainApplication('return Collections.emptyList();', 'java'));
  const manifest = { application: [{}] };
  configureClickReceiver(manifest); configureClickReceiver(manifest);
  assert.equal(manifest.application[0].receiver.length, 2);
  assert.deepEqual(manifest.application[0].receiver[0].$, { 'android:name': 'cn.jiguang.plugins.push.receiver.JPushModuleReceiver', 'tools:node': 'remove' });
  assert.equal(manifest.application[0].receiver[1].$['android:exported'], 'false');
  const action = manifest.application[0].receiver[1]['intent-filter'][0].action[0].$['android:name'];
  assert.equal(action, 'cn.jpush.android.intent.RECEIVER_MESSAGE');
  // Keep the replacement interoperable with the installed upstream SDK receiver.
  const upstream = fs.readFileSync(path.join(path.dirname(require.resolve('jpush-react-native/package.json')), 'android/src/main/AndroidManifest.xml'), 'utf8');
  assert.ok(upstream.includes(`<action android:name="${action}"`));
});
