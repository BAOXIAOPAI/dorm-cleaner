const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withAppBuildGradle, withProjectBuildGradle, withMainApplication, withDangerousMod } = require('expo/config-plugins');

const SDK_VERSION = '6.3.0';
// The pinned React Native 0.76.7 Gradle catalog already resolves this version.
const AGP_VERSION = '8.6.0';
const OPTIONAL_PERMISSIONS = [
  'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'ACCESS_BACKGROUND_LOCATION',
  'READ_PHONE_STATE', 'READ_PHONE_NUMBERS', 'GET_TASKS', 'ACCESS_WIFI_STATE',
  'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE',
  'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO',
].map(name => `android.permission.${name}`);

function normalizeOptions(value = {}) {
  const appKey = value.appKey || '';
  const channel = value.channel || 'susu-preview';
  if (appKey && !/^[a-f0-9]{24}$/i.test(appKey)) throw new Error('JPush AppKey must be the real 24-character application key');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(channel)) throw new Error('Invalid JPush channel');
  const result = { appKey, channel };
  for (const vendor of ['huawei', 'honor', 'vivo']) {
    if (!value[vendor]) continue;
    if (!appKey) throw new Error(`${vendor} configuration requires a real JPush AppKey`);
    const v = value[vendor];
    if (vendor === 'huawei') {
      if (typeof v.agconnectFile !== 'string' || !v.agconnectFile.trim()) throw new Error('Huawei requires agconnect-services.json');
      result.huawei = { agconnectFile: v.agconnectFile };
    } else {
      if (typeof v.appId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(v.appId)) throw new Error(`Invalid ${vendor} AppID`);
      result[vendor] = { appId: v.appId };
      if (vendor === 'vivo') {
        if (typeof v.appKey !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(v.appKey)) throw new Error('Invalid vivo AppKey');
        result.vivo.appKey = v.appKey;
      }
    }
  }
  return result;
}

function withoutGenerated(contents, name) {
  return contents.replace(new RegExp(`\\n?[ \\t]*// @susu-jpush:${name}:start[\\s\\S]*?// @susu-jpush:${name}:end\\n?`, 'g'), '');
}
function block(name, text) {
  return `\n// @susu-jpush:${name}:start\n${text}\n// @susu-jpush:${name}:end\n`;
}
function afterOpening(contents, expression, addition, label) {
  if (!expression.test(contents)) throw new Error(`Unsupported Android Gradle template: missing ${label}`);
  return contents.replace(expression, match => match + addition);
}
function applyAppGradle(contents, rawOptions) {
  const o = normalizeOptions(rawOptions);
  let result = withoutGenerated(withoutGenerated(withoutGenerated(contents, 'placeholders'), 'dependencies'), 'agconnect');
  const values = [`JPUSH_APPKEY: '${o.appKey}'`, `JPUSH_CHANNEL: '${o.channel}'`];
  if (o.honor) values.push(`HONOR_APPID: '${o.honor.appId}'`);
  if (o.vivo) values.push(`VIVO_APPID: '${o.vivo.appId}'`, `VIVO_APPKEY: '${o.vivo.appKey}'`);
  // Empty placeholders permit an unconfigured binary to build. JS never initializes that SDK.
  if (!/\bdefaultConfig\s*\{/.test(result)) throw new Error('Unsupported Android Gradle template: missing defaultConfig');
  // Append after the original android block so an existing assignment cannot erase our values.
  result += block('placeholders', `android { defaultConfig { manifestPlaceholders += [${values.join(', ')}] } }`);
  // Our app's receiver subclasses the RN bridge and imports JPush SDK types.
  // The bridge's implementation dependency is runtime-transitive, not exported to app javac.
  const dependencies = [`    implementation 'cn.jiguang.sdk:jpush:${SDK_VERSION}'`,
    ...['huawei', 'honor', 'vivo'].filter(vendor => o[vendor]).map(vendor => `    implementation 'cn.jiguang.sdk.plugin:${vendor}:${SDK_VERSION}'`)];
  result = afterOpening(result, /^\s*dependencies\s*\{/m, block('dependencies', dependencies.join('\n')), 'dependencies');
  if (o.huawei) result += block('agconnect', "apply plugin: 'com.huawei.agconnect'");
  return result;
}
function applyProjectGradle(contents, rawOptions) {
  const o = normalizeOptions(rawOptions);
  let result = withoutGenerated(contents, 'repositories').replace(
    /classpath\((['"])com\.android\.tools\.build:gradle:[0-9.]+\1\) \/\* @susu-jpush:agp-version \*\//g,
    (_match, quote) => `classpath(${quote}com.android.tools.build:gradle${quote})`,
  );
  const repos = [];
  if (o.huawei) repos.push("maven { url 'https://developer.huawei.com/repo/' }");
  if (o.honor) repos.push("maven { url 'https://developer.hihonor.com/repo' }");
  if (!repos.length) return result;
  if (!/\bbuildscript\s*\{/.test(result) || !/\ballprojects\s*\{/.test(result)) throw new Error('Unsupported project Gradle template');
  if (o.huawei) {
    // AGCP 1.9.1.301 reads the declared Dependency.version, not the resolved catalog.
    // Make only Expo's existing versionless declaration explicit; preserve user-pinned versions.
    const versionless = /classpath\((['"])com\.android\.tools\.build:gradle\1\)/g;
    const declarations = [...result.matchAll(versionless)];
    if (declarations.length === 1) result = result.replace(versionless, (_match, quote) =>
      `classpath(${quote}com.android.tools.build:gradle:${AGP_VERSION}${quote}) /* @susu-jpush:agp-version */`);
    else if (declarations.length || !/classpath\((['"])com\.android\.tools\.build:gradle:[^'"]+\1\)/.test(result)) {
      throw new Error('Unsupported project Gradle template: expected one Android Gradle plugin declaration');
    }
  }
  const classpath = o.huawei ? "\n    dependencies { classpath 'com.huawei.agconnect:agcp:1.9.1.301' }" : '';
  return block('repositories', `buildscript {\n    repositories { google(); mavenCentral(); ${repos.join('; ')} }${classpath}\n}\nallprojects { repositories { ${repos.join('; ')} } }`) + result;
}
function removeOptionalPermissions(manifest) {
  manifest.$ = { ...manifest.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
  const list = manifest['uses-permission'] || [];
  for (const name of OPTIONAL_PERMISSIONS) {
    const existing = list.find(item => item.$?.['android:name'] === name);
    if (existing) existing.$ = { 'android:name': name, 'tools:node': 'remove' };
    else list.push({ $: { 'android:name': name, 'tools:node': 'remove' } });
  }
  manifest['uses-permission'] = list;
  return manifest;
}

function applyMainApplication(contents, language) {
  if (contents.includes('com.susu.push.SusuPushPackage')) return contents;
  if (language === 'kt' && /PackageList\(this\)\.packages\b/.test(contents)) {
    return contents.replace(/PackageList\(this\)\.packages\b/, 'PackageList(this).packages.apply { add(com.susu.push.SusuPushPackage()) }');
  }
  if (language === 'java' && /List<ReactPackage>\s+(\w+)\s*=\s*new PackageList\(this\)\.getPackages\(\);/.test(contents)) {
    return contents.replace(/List<ReactPackage>\s+(\w+)\s*=\s*new PackageList\(this\)\.getPackages\(\);/, (match, variable) => `${match}\n${variable}.add(new com.susu.push.SusuPushPackage());`);
  }
  throw new Error('Unsupported MainApplication template for buffered push clicks');
}

function configureClickReceiver(manifest) {
  const application = manifest.application?.[0];
  if (!application) throw new Error('Android manifest application is missing');
  const receivers = application.receiver || (application.receiver = []);
  const original = 'cn.jiguang.plugins.push.receiver.JPushModuleReceiver';
  if (!receivers.some(r => r.$?.['android:name'] === original)) receivers.push({ $: { 'android:name': original, 'tools:node': 'remove' } });
  // JPush >=5.4.0 requires RECEIVER_MESSAGE (with R), including our pinned 6.3.0.
  // https://docs.jiguang.cn/jpush/client/Android/android_guide
  if (!receivers.some(r => r.$?.['android:name'] === 'com.susu.push.SusuPushReceiver')) receivers.push({
    $: { 'android:name': 'com.susu.push.SusuPushReceiver', 'android:enabled': 'true', 'android:exported': 'false' },
    'intent-filter': [{ action: [{ $: { 'android:name': 'cn.jpush.android.intent.RECEIVER_MESSAGE' } }], category: [{ $: { 'android:name': '${applicationId}' } }] }],
  });
}

function validateHuaweiClientConfiguration(data, packageName) {
  if (!data || typeof data !== 'object' || data.client?.package_name !== packageName) throw new Error('Huawei client configuration package does not match this Android build');
  if (typeof data.client.app_id !== 'string' || !/^[0-9]{1,30}$/.test(data.client.app_id)) throw new Error('Huawei client configuration requires the real application AppID');
  const check = value => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (['client_secret', 'private_key', 'master_secret', 'api_key'].includes(key.toLowerCase()) && item !== null && item !== undefined && item !== '') {
        throw new Error('Download Huawei client configuration with Do not include key enabled; server credentials must not enter the APK');
      }
      check(item);
    }
  };
  check(data);
  return data;
}

function withJPush(config, rawOptions = {}) {
  const options = normalizeOptions(rawOptions);
  config = withAndroidManifest(config, mod => {
    removeOptionalPermissions(mod.modResults.manifest);
    configureClickReceiver(mod.modResults.manifest);
    return mod;
  });
  config = withAppBuildGradle(config, mod => {
    if (mod.modResults.language !== 'groovy') throw new Error('JPush integration currently supports the pinned Expo 52 Groovy template');
    mod.modResults.contents = applyAppGradle(mod.modResults.contents, options);
    return mod;
  });
  config = withProjectBuildGradle(config, mod => {
    if (mod.modResults.language !== 'groovy') throw new Error('JPush integration requires Groovy Gradle');
    mod.modResults.contents = applyProjectGradle(mod.modResults.contents, options);
    return mod;
  });
  config = withMainApplication(config, mod => {
    mod.modResults.contents = applyMainApplication(mod.modResults.contents, mod.modResults.language);
    return mod;
  });
  config = withDangerousMod(config, ['android', async mod => {
    const target = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/java/com/susu/push');
    fs.mkdirSync(target, { recursive: true });
    for (const name of ['SusuPushOpenBuffer.java', 'SusuPushReceiver.java', 'SusuPushPackage.java']) {
      fs.copyFileSync(path.join(__dirname, 'android', name), path.join(target, name));
    }
    return mod;
  }]);
  if (options.huawei) config = withDangerousMod(config, ['android', async mod => {
    const input = path.resolve(mod.modRequest.projectRoot, options.huawei.agconnectFile);
    const data = JSON.parse(fs.readFileSync(input, 'utf8'));
    validateHuaweiClientConfiguration(data, mod.android?.package);
    fs.copyFileSync(input, path.join(mod.modRequest.platformProjectRoot, 'app', 'agconnect-services.json'));
    return mod;
  }]);
  return config;
}

module.exports = withJPush;
module.exports.normalizeOptions = normalizeOptions;
module.exports.applyAppGradle = applyAppGradle;
module.exports.applyProjectGradle = applyProjectGradle;
module.exports.removeOptionalPermissions = removeOptionalPermissions;
module.exports.applyMainApplication = applyMainApplication;
module.exports.configureClickReceiver = configureClickReceiver;
module.exports.validateHuaweiClientConfiguration = validateHuaweiClientConfiguration;
