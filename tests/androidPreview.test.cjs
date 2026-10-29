const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { validatePublicEnv, removeReleaseSigning } = require('../scripts/prepare-android-preview.cjs');
const template = `android {
  defaultConfig { applicationId 'com.dorm.cleaner.preview' }
  signingConfigs { debug { storeFile file('debug.keystore') } }
  buildTypes {
    debug { signingConfig signingConfigs.debug }
    release {
      // keep the debug build's signing config; release is signed locally
      signingConfig signingConfigs.debug
      proguardFiles 'a{b}.pro'
    }
  }
}`;
test('Android preview preparation only removes release signing and is idempotent', () => {
  const out = removeReleaseSigning(template);
  assert.ok(out.includes('debug { signingConfig signingConfigs.debug }'));
  assert.ok(out.includes("proguardFiles 'a{b}.pro'"));
  assert.equal((out.match(/signingConfig signingConfigs.debug/g) || []).length, 1);
  assert.equal(removeReleaseSigning(out), out);
});
test('Android preview preparation refuses production packages and unknown signing configurations', () => {
  assert.throws(() => removeReleaseSigning(template.replace('com.dorm.cleaner.preview', 'com.dorm.cleaner')), /applicationId/);
  assert.throws(() => removeReleaseSigning(template.replace('      signingConfig signingConfigs.debug', '      signingConfig signingConfigs.production')), /Unexpected/);
  assert.throws(() => removeReleaseSigning(template.replace('    release {', '    release {\n      signingConfig signingConfigs.debug')), /Unexpected/);
});
test('Android preview build requires public cloud configuration and excludes private credentials', () => {
  const env = { DORM_ANDROID_PREVIEW: '1', EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example' };
  assert.doesNotThrow(() => validatePublicEnv(env));
  assert.throws(() => validatePublicEnv({ ...env, DORM_ANDROID_PREVIEW: '' }), /DORM_ANDROID_PREVIEW/);
  assert.throws(() => validatePublicEnv({ ...env, EXPO_PUBLIC_SUPABASE_URL: 'http://fixture.supabase.co' }), /HTTPS/);
  assert.throws(() => validatePublicEnv({ ...env, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_private' }), /private/);
  const jwt = `header.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.signature`;
  assert.throws(() => validatePublicEnv({ ...env, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt }), /private/);
});

test('the Android native module graph stays compatible with Expo SDK 52', () => {
  const expoRoot = path.dirname(require.resolve('expo/package.json'));
  const autolinkingRoot = path.dirname(require.resolve('expo-modules-autolinking/package.json', { paths: [expoRoot] }));
  const env = { ...process.env }; delete env.FORCE_COLOR;
  const graph = JSON.parse(execFileSync(process.execPath, [path.join(autolinkingRoot, 'bin/expo-modules-autolinking.js'), 'resolve', '--platform', 'android', '--json'], { encoding: 'utf8', env }));
  const versions = new Map(graph.modules.map(module => [module.packageName, module.packageVersion]));
  assert.equal(versions.has('@expo/dom-webview'), false, 'Unused wildcard DOM peer must not link a newer SDK into this app');
  for (const [name, major] of [['expo', '52'], ['expo-font', '13'], ['expo-system-ui', '4'], ['expo-modules-core', '2']]) {
    assert.ok(versions.get(name)?.startsWith(`${major}.`), `${name} must use the SDK 52 native family`);
  }
});
