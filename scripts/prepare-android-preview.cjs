const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const PREVIEW_PACKAGE = 'com.dorm.cleaner.preview';
const UNSIGNED_MARK = '// Preview is signed locally; no signing key is uploaded to CI.';

function validatePublicEnv(env = process.env) {
  if (env.DORM_ANDROID_PREVIEW !== '1') throw new Error('Set DORM_ANDROID_PREVIEW=1 for the isolated preview package.');
  let url;
  try { url = new URL(env.EXPO_PUBLIC_SUPABASE_URL); } catch { throw new Error('Missing or invalid public Supabase URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('The public Supabase URL must use HTTPS without credentials.');
  const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  let isPublic = /^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
  if (!isPublic && key.split('.').length === 3) {
    try { isPublic = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon'; } catch {}
  }
  if (!isPublic) throw new Error('A public Supabase publishable/anon key is required; private/service-role keys are forbidden.');
}

// Find a generated Groovy block without counting braces in strings or comments.
function blockEnd(source, open) {
  let depth = 0, quote = '', lineComment = false, blockComment = false;
  for (let i = open; i < source.length; i++) {
    const char = source[i], next = source[i + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) { if (char === '\\') i++; else if (char === quote) quote = ''; continue; }
    if (char === '/' && next === '/') { lineComment = true; i++; continue; }
    if (char === '/' && next === '*') { blockComment = true; i++; continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '{') depth++;
    if (char === '}' && --depth === 0) return i;
  }
  throw new Error('Generated Gradle block is incomplete.');
}

function removeReleaseSigning(source) {
  if (!new RegExp(`applicationId\\s+["']${PREVIEW_PACKAGE.replaceAll('.', '\\.')}["']`).test(source)) {
    throw new Error('Generated applicationId must be com.dorm.cleaner.preview; refusing to change a production package.');
  }
  const buildTypes = /\bbuildTypes\s*\{/.exec(source);
  if (!buildTypes) throw new Error('Generated buildTypes block was not found.');
  const start = source.indexOf('{', buildTypes.index);
  const end = blockEnd(source, start);
  const body = source.slice(start + 1, end);
  const releases = [...body.matchAll(/\brelease\s*\{/g)];
  if (releases.length !== 1) throw new Error('Expected one generated release build type.');
  const releaseStart = start + 1 + releases[0].index + releases[0][0].lastIndexOf('{');
  const releaseEnd = blockEnd(source, releaseStart);
  const releaseBody = source.slice(releaseStart + 1, releaseEnd);
  const signingLines = [...releaseBody.matchAll(/^\s*signingConfig\s+signingConfigs\.debug\s*$/gm)];
  if (!signingLines.length && releaseBody.includes(UNSIGNED_MARK) && !/\bsigningConfig\b/.test(releaseBody)) return source;
  if (signingLines.length !== 1 || [...releaseBody.matchAll(/\bsigningConfig\b/g)].length !== 1) {
    throw new Error('Unexpected release signing configuration; no broad Gradle replacement was made.');
  }
  const unsignedBody = releaseBody.replace(/^\s*signingConfig\s+signingConfigs\.debug\s*$/m, `\n            ${UNSIGNED_MARK}`);
  return source.slice(0, releaseStart + 1) + unsignedBody + source.slice(releaseEnd);
}

function prepare() {
  validatePublicEnv();
  const gradlePath = path.join(ROOT, 'android/app/build.gradle');
  const original = fs.readFileSync(gradlePath, 'utf8');
  const unsigned = removeReleaseSigning(original);
  if (unsigned !== original) fs.writeFileSync(gradlePath, unsigned);
  console.log('Verified isolated preview package and removed release-only debug signing.');
}

function collect() {
  validatePublicEnv();
  const source = fs.readFileSync(path.join(ROOT, 'android/app/build.gradle'), 'utf8');
  if (removeReleaseSigning(source) !== source) throw new Error('Run --prepare before building the unsigned APK.');
  const version = /versionName\s+["']([^"']+)["']/.exec(source)?.[1];
  const versionCode = /versionCode\s+(\d+)/.exec(source)?.[1];
  if (!version || !/^[0-9][A-Za-z0-9.+_-]*$/.test(version) || !versionCode) throw new Error('Invalid generated Android version metadata.');
  const commit = process.env.GITHUB_SHA || 'local';
  if (!/^(?:[0-9a-f]{40}|local)$/.test(commit)) throw new Error('Unexpected build commit metadata.');
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Android SDK path is unavailable.');
  const artifactName = `hezhu-android-unsigned-${version}-${commit.slice(0, 7)}`;
  const apkName = `${artifactName}.apk`;
  const output = path.join(ROOT, 'dist/android-preview');
  fs.mkdirSync(output, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'android/app/build/outputs/apk/release/app-release-unsigned.apk'), path.join(output, apkName));
  fs.copyFileSync(path.join(sdk, 'build-tools/35.0.0/lib/apksigner.jar'), path.join(output, 'apksigner.jar'));
  const hashes = [apkName, 'apksigner.jar'].map((name) => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(output, name))).digest('hex');
    return `${hash}  ${name}`;
  });
  fs.writeFileSync(path.join(output, 'SHA256SUMS'), hashes.join('\n') + '\n');
  fs.writeFileSync(path.join(output, 'BUILD_README.md'), `# 苏宿 Android 体验版 · 未签名构建产物\n\n` +
    `- 包名：${PREVIEW_PACKAGE}\n- 版本：${version} (${versionCode})\n- 提交：${commit}\n- 构建时间：${new Date().toISOString()}\n\n` +
    `这份 APK 尚未签名，不能直接安装。它由 release 构建生成，已包含 JavaScript 和资源；签署后的体验包无需 Metro 开发服务器。\n\n` +
    `下载后先验证 SHA256SUMS；使用本机固定保存的私有体验签名和随包 apksigner.jar 签署 APK，再执行 apksigner verify。私钥不在此产物、Git 仓库或 CI 中。不要每次构建重新生成签名，否则无法覆盖升级。\n\n` +
    `这是独立 .preview 包名的内部体验构建，不是 Google Play 生产发行包。Supabase 使用构建时注入的公开 URL 与 publishable/anon key，不包含服务端密钥。APK 打包成功不代表已完成真机验收。\n\n` +
    `apksigner.jar 来自 GitHub runner 官方预装 Android SDK Build Tools 35.0.0。签名之后不得再修改 APK。\n`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `artifact_name=${artifactName}\n`);
  console.log(`Collected unsigned preview ${version} (${versionCode}) and signing-tool checksums.`);
}

if (require.main === module) {
  try {
    const mode = process.argv[2] || '--prepare';
    if (mode === '--validate-env') { validatePublicEnv(); console.log('Public cloud configuration is present; values were not printed.'); }
    else if (mode === '--prepare') prepare();
    else if (mode === '--collect') collect();
    else throw new Error('Use --validate-env, --prepare or --collect.');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { validatePublicEnv, removeReleaseSigning };
