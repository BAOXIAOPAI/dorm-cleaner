const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { validatePublicEnv, removeReleaseSigning } = require('../scripts/prepare-android-preview.cjs');
const { parseBuildMetadata, inspectArtifact, createProvenance } = require('../scripts/sign-android-preview.cjs');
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

test('React Native autolinking imports the Expo package class that actually exists', () => {
  const fs = require('node:fs');
  const expoRoot = path.dirname(require.resolve('expo/package.json'));
  const autolinkingRoot = path.dirname(require.resolve('expo-modules-autolinking/package.json', { paths: [expoRoot] }));
  const env = { ...process.env }; delete env.FORCE_COLOR;
  const config = JSON.parse(execFileSync(process.execPath, [path.join(autolinkingRoot, 'bin/expo-modules-autolinking.js'), 'react-native-config', '--platform', 'android', '--json'], { encoding: 'utf8', env }));
  const source = fs.readFileSync(path.join(expoRoot, 'android/src/main/java/expo/modules/ExpoModulesPackage.kt'), 'utf8');
  const namespace = /^package ([\w.]+)/m.exec(source)?.[1];
  assert.ok(namespace);
  assert.equal(config.dependencies.expo.platforms.android.packageImportPath, `import ${namespace}.ExpoModulesPackage;`);
  assert.equal(config.dependencies.expo.platforms.android.packageInstance, 'new ExpoModulesPackage()');
});

const checksum = (value) => crypto.createHash('sha256').update(value).digest('hex');
const metadataReadme = ({ version = '0.1.0', versionCode = 1, commit = '5d52f21' + 'a'.repeat(33) } = {}) =>
  `# 合住 Android 体验版 · 未签名构建产物\n\n- 包名：com.dorm.cleaner.preview\n- 版本：${version} (${versionCode})\n- 提交：${commit}\n- 构建时间：2026-10-29T02:30:00.000Z\n\n这份 APK 尚未签名，不能直接安装。\n`;

// Only public fake artifacts are used here. No JVM/keytool or signing material is touched.
function artifactFixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hezhu-artifact-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const readme = metadataReadme(options);
  const metadata = parseBuildMetadata(readme);
  const apkName = `${options.prefix || 'susu'}-android-unsigned-${metadata.versionName}-${metadata.commit.slice(0, 7)}.apk`;
  const contents = { [apkName]: 'fixture unsigned APK bytes', 'apksigner.jar': 'fixture official tool bytes' };
  for (const [name, bytes] of Object.entries(contents)) fs.writeFileSync(path.join(dir, name), bytes);
  fs.writeFileSync(path.join(dir, 'BUILD_README.md'), readme);
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), Object.entries(contents).map(([name, bytes]) => `${checksum(bytes)}  ${name}`).join('\n') + '\n');
  return { dir, apkName, metadata, readme, contents };
}

test('preview signing derives the old artifact version from its build metadata, not the checkout', (t) => {
  const checkoutVersion = require('../package.json').version;
  const version = checkoutVersion === '0.1.0' ? '0.0.9' : '0.1.0';
  const fixture = artifactFixture(t, { version, versionCode: 1 });
  const artifact = inspectArtifact(fixture.dir);
  assert.equal(artifact.metadata.versionName, version);
  assert.equal(artifact.signedName, `susu-${version}-preview.apk`);
  assert.notEqual(artifact.signedName, `susu-${checkoutVersion}-preview.apk`);
  assert.equal(artifact.apkSha256, checksum(fixture.contents[fixture.apkName]));
  assert.equal(artifact.apksignerSha256, checksum(fixture.contents['apksigner.jar']));
});

test('historical hezhu artifacts remain verifiable and new signed output uses susu', (t) => {
  const fixture = artifactFixture(t, { prefix: 'hezhu', version: '0.3.4', versionCode: 7 });
  const artifact = inspectArtifact(fixture.dir);
  assert.equal(artifact.apkName, fixture.apkName);
  assert.equal(artifact.signedName, 'susu-0.3.4-preview.apk');
  assert.equal(artifact.metadata.packageName, 'com.dorm.cleaner.preview');
});

test('preview signing rejects mixed APK directories even if the extra APK is not in checksums', (t) => {
  const fixture = artifactFixture(t);
  fs.writeFileSync(path.join(fixture.dir, 'another-build.apk'), 'second build');
  assert.throws(() => inspectArtifact(fixture.dir), /exactly one/);
});

test('preview signing rejects an APK or signing-tool checksum mismatch before signing', (t) => {
  for (const file of ['apk', 'tool']) {
    const fixture = artifactFixture(t);
    const name = file === 'apk' ? fixture.apkName : 'apksigner.jar';
    fs.appendFileSync(path.join(fixture.dir, name), 'tampered');
    assert.throws(() => inspectArtifact(fixture.dir), /checksum mismatch/);
  }
});

test('preview signing requires artifact filename version and short commit to match build metadata', (t) => {
  const fixture = artifactFixture(t);
  fs.writeFileSync(path.join(fixture.dir, 'BUILD_README.md'), fixture.readme.replace('- 版本：0.1.0 (1)', '- 版本：0.2.0 (2)'));
  assert.throws(() => inspectArtifact(fixture.dir), /filename does not match/);
  fs.writeFileSync(path.join(fixture.dir, 'BUILD_README.md'), fixture.readme.replace(fixture.metadata.commit, 'b'.repeat(40)));
  assert.throws(() => inspectArtifact(fixture.dir), /filename does not match/);
});

test('preview metadata rejects production packages, ambiguous fields and invalid Android versions', () => {
  const readme = metadataReadme();
  assert.throws(() => parseBuildMetadata(readme.replace('com.dorm.cleaner.preview', 'com.dorm.cleaner')), /isolated preview package/);
  assert.throws(() => parseBuildMetadata(readme.replace('- 版本：0.1.0 (1)', '- 版本：0.1.0 (1)\n- 版本：invalid')), /one valid version/);
  assert.throws(() => parseBuildMetadata(metadataReadme({ versionCode: 2147483648 })), /versionCode/);
  assert.throws(() => parseBuildMetadata(metadataReadme({ commit: '5d52f21' })), /one valid commit/);
  assert.throws(() => parseBuildMetadata(readme.replace('2026-10-29T02:30:00.000Z', '2026-02-30T02:30:00.000Z')), /invalid ISO/);
  assert.deepEqual(parseBuildMetadata(readme.replace(/\n/g, '\r\n')), parseBuildMetadata(readme));
});

test('signed APK provenance retains source commit, versionCode, both hashes and verified certificate', (t) => {
  const fixture = artifactFixture(t);
  const artifact = inspectArtifact(fixture.dir);
  const signedHash = 'c'.repeat(64), certificateHash = 'd'.repeat(64);
  const provenance = createProvenance(artifact, artifact.signedName, signedHash, certificateHash, '2026-10-29T03:00:00.000Z');
  assert.equal(provenance.commit, fixture.metadata.commit);
  assert.equal(provenance.versionName, '0.1.0');
  assert.equal(provenance.versionCode, 1);
  assert.equal(provenance.sourceApk.sha256, artifact.apkSha256);
  assert.equal(provenance.signingTool.sha256, artifact.apksignerSha256);
  assert.equal(provenance.signedApk.sha256, signedHash);
  assert.equal(provenance.signedApk.certificateSha256, certificateHash);
  assert.equal(provenance.signedAt, '2026-10-29T03:00:00.000Z');
  assert.equal(Object.hasOwn(provenance, 'dir'), false, 'Do not leak local paths into distributed provenance');
  assert.throws(() => createProvenance(artifact, artifact.signedName, signedHash, ''), /certificate SHA-256/);
});
