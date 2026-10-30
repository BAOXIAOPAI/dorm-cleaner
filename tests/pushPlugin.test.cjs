const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { applyAppGradle, applyProjectGradle, normalizeOptions, removeOptionalPermissions, applyMainApplication, configureClickReceiver, validateHuaweiClientConfiguration } = require('../plugins/withJPush.js');
const app = "apply plugin: 'com.android.application'\nandroid {\n defaultConfig {\n  applicationId 'com.dorm.cleaner.preview'\n  manifestPlaceholders = [existing: 'keep']\n }\n}\ndependencies {\n implementation('com.facebook.react:react-android')\n}\n";
const project = "buildscript { repositories { google(); mavenCentral() } dependencies { classpath('com.android.tools.build:gradle') } }\nallprojects { repositories { mavenCentral() } }\n";
const configured = { appKey: 'a'.repeat(24), honor: { appId: '12345' }, vivo: { appId: '456', appKey: 'vivo_key' }, huawei: { agconnectFile: './native-config/agconnect-services.json' } };
test('unconfigured JPush builds with empty placeholders and preserves existing config', () => {
  const result = applyAppGradle(app, {});
  assert.match(result, /JPUSH_APPKEY: ''/);
  assert.match(result, /existing: 'keep'/);
  assert.match(result, /manifestPlaceholders \+=/);
  assert.equal((result.match(/implementation 'cn\.jiguang\.sdk:jpush:6\.3\.0'/g) || []).length, 1);
  const upstreamGradle = fs.readFileSync(path.join(path.dirname(require.resolve('jpush-react-native/package.json')), 'android/build.gradle'), 'utf8');
  assert.match(upstreamGradle, /implementation 'cn\.jiguang\.sdk:jpush:6\.3\.0'/);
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
  assert.equal((removed.match(/implementation 'cn\.jiguang\.sdk:jpush:6\.3\.0'/g) || []).length, 1);
});
test('Huawei exposes the existing React Native AGP version without changing unconfigured builds', () => {
  const rnDir = path.dirname(require.resolve('react-native/package.json'));
  const pluginDir = path.dirname(require.resolve('@react-native/gradle-plugin/package.json', { paths: [rnDir] }));
  const catalog = fs.readFileSync(path.join(pluginDir, 'gradle/libs.versions.toml'), 'utf8');
  const agp = /^agp = "([0-9.]+)"$/m.exec(catalog)?.[1];
  assert.equal(agp, '8.6.0');
  const huawei = applyProjectGradle(project, configured);
  assert.ok(huawei.includes(`classpath('com.android.tools.build:gradle:${agp}')`));
  assert.equal(applyProjectGradle(huawei, configured), huawei);
  assert.equal(applyProjectGradle(huawei, {}), project);
  assert.equal(applyProjectGradle(project, {}), project);
  const quoted = project.replace("classpath('com.android.tools.build:gradle')", 'classpath("com.android.tools.build:gradle")');
  assert.equal(applyProjectGradle(applyProjectGradle(quoted, configured), {}), quoted);
  const explicit = project.replace('com.android.tools.build:gradle\'', 'com.android.tools.build:gradle:8.6.0\'');
  assert.equal(applyProjectGradle(applyProjectGradle(explicit, configured), {}), explicit);
  assert.throws(() => applyProjectGradle(project.replace("classpath('com.android.tools.build:gradle')", ''), configured), /Android Gradle plugin declaration/);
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
test('Huawei only accepts the real matching AppID configuration without embedded server secrets', () => {
  const value = { client: { package_name: 'com.dorm.cleaner.preview', app_id: '123456789', project_id: '10123456789' }, configuration_version: '3.0' };
  assert.equal(validateHuaweiClientConfiguration(value, 'com.dorm.cleaner.preview'), value);
  assert.throws(() => validateHuaweiClientConfiguration(value, 'com.dorm.cleaner'), /package/);
  assert.throws(() => validateHuaweiClientConfiguration({ client: { package_name: 'com.dorm.cleaner.preview' } }, 'com.dorm.cleaner.preview'), /AppID/);
  for (const key of ['client_secret', 'private_key', 'master_secret', 'api_key']) {
    assert.throws(() => validateHuaweiClientConfiguration({ ...value, metadata: { [key]: 'must-never-be-packaged' } }, 'com.dorm.cleaner.preview'), error => /Do not include key/.test(error.message) && !error.message.includes('must-never-be-packaged'));
  }
});
