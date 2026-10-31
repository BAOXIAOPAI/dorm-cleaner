const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const PREVIEW_PACKAGE = 'com.dorm.cleaner.preview';
const digest = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function parseBuildMetadata(readme) {
  const text = readme.replace(/\r\n/g, '\n');
  const field = (pattern, label, sourceLabel) => {
    const matches = [...text.matchAll(pattern)];
    const declared = text.split('\n').filter((line) => line.startsWith(`- ${sourceLabel}：`));
    if (matches.length !== 1 || declared.length !== 1) throw new Error(`Build metadata must contain one valid ${label} field`);
    return matches[0];
  };
  const packageName = field(/^- 包名：([^\n]+)$/gm, 'package', '包名')[1];
  if (packageName !== PREVIEW_PACKAGE) throw new Error('Build metadata must use the isolated preview package');
  const version = field(/^- 版本：([0-9][A-Za-z0-9.+_-]*) \(([1-9][0-9]*)\)$/gm, 'version', '版本');
  const versionCode = Number(version[2]);
  if (!Number.isSafeInteger(versionCode) || versionCode > 2147483647) throw new Error('Build metadata contains an invalid Android versionCode');
  const commit = field(/^- 提交：([0-9a-f]{40})$/gm, 'commit', '提交')[1];
  const builtAt = field(/^- 构建时间：(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/gm, 'build time', '构建时间')[1];
  if (!Number.isFinite(Date.parse(builtAt)) || new Date(builtAt).toISOString() !== builtAt) throw new Error('Build metadata contains an invalid ISO build time');
  return { packageName, versionName: version[1], versionCode, commit, builtAt };
}

// Validate only public build artifacts before opening or generating signing material.
function inspectArtifact(directory) {
  const dir = path.resolve(directory);
  const files = fs.readdirSync(dir, { withFileTypes: true });
  const apks = files.filter((file) => /\.apk$/i.test(file.name));
  if (apks.length !== 1 || !apks[0].isFile()) throw new Error('Artifact directory must contain exactly one regular APK file');
  const metadataFile = files.find((file) => file.name === 'BUILD_README.md');
  const sumsFile = files.find((file) => file.name === 'SHA256SUMS');
  if (!metadataFile?.isFile() || !sumsFile?.isFile()) throw new Error('Artifact build metadata or checksums are missing');
  const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8').trim().split(/\r?\n/);
  const verified = new Map();
  for (const line of sums) {
    const match = /^([0-9a-f]{64})  ([A-Za-z0-9._-]+)$/.exec(line);
    if (!match || verified.has(match[2])) throw new Error('Unexpected or duplicate artifact checksum entry');
    if (!files.find((file) => file.name === match[2])?.isFile()) throw new Error(`Artifact checksum entry must name a regular file: ${match[2]}`);
    const actual = digest(path.join(dir, match[2]));
    if (actual !== match[1]) throw new Error(`Artifact checksum mismatch: ${match[2]}`);
    verified.set(match[2], actual);
  }
  const apkName = apks[0].name;
  if (!verified.has(apkName) || !verified.has('apksigner.jar')) throw new Error('Verified APK or official signing tool is missing');
  const metadata = parseBuildMetadata(fs.readFileSync(path.join(dir, 'BUILD_README.md'), 'utf8'));
  // Keep historical unsigned artifacts usable for rollback with the fixed key.
  const expectedNames = ['susu', 'hezhu'].map(prefix => `${prefix}-android-unsigned-${metadata.versionName}-${metadata.commit.slice(0, 7)}.apk`);
  if (!expectedNames.includes(apkName)) throw new Error('APK filename does not match its build version and commit metadata');
  return { dir, apkName, signedName: `susu-${metadata.versionName}-preview.apk`, apkSha256: verified.get(apkName), apksignerSha256: verified.get('apksigner.jar'), metadata };
}

function createProvenance(artifact, signedName, signedSha256, certificateSha256, signedAt = new Date().toISOString()) {
  if (!/^[0-9a-f]{64}$/.test(signedSha256) || !/^[0-9a-f]{64}$/.test(certificateSha256)) throw new Error('Verified APK and certificate SHA-256 digests are required');
  return {
    schemaVersion: 1, ...artifact.metadata, signedAt,
    sourceApk: { file: artifact.apkName, sha256: artifact.apkSha256 },
    signingTool: { file: 'apksigner.jar', sha256: artifact.apksignerSha256 },
    signedApk: { file: signedName, sha256: signedSha256, certificateSha256 },
  };
}

function run(command, args, env) {
  const result = spawnSync(command, args, { encoding: 'utf8', env: env || process.env });
  if (result.status !== 0) throw new Error(result.stderr || result.error?.message || `${command} failed`);
  return result.stdout;
}

function sign(directory) {
  const artifact = inspectArtifact(directory);
  const { dir, apkName, signedName } = artifact;
  const signingDir = path.join(ROOT, '.android-signing');
  fs.mkdirSync(signingDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(signingDir, 0o700);
  const keystore = path.join(signingDir, 'preview.keystore');
  const passwordFile = path.join(signingDir, 'password.txt');
  if (fs.existsSync(keystore) !== fs.existsSync(passwordFile)) throw new Error('Incomplete existing signing material; refusing to replace or rotate it');
  if (!fs.existsSync(keystore)) {
    const password = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(passwordFile, password + '\n', { mode: 0o600 });
    try {
      run('keytool', ['-genkeypair', '-keystore', keystore, '-storetype', 'JKS', '-alias', 'hezhu-preview', '-keyalg', 'RSA', '-keysize', '2048', '-sigalg', 'SHA256withRSA', '-validity', '10000', '-dname', 'CN=Hezhu Preview, OU=Internal Preview, O=Hezhu, C=CN', '-storepass:env', 'HEZHU_SIGNING_PASSWORD', '-keypass:env', 'HEZHU_SIGNING_PASSWORD'], { ...process.env, HEZHU_SIGNING_PASSWORD: password });
      fs.chmodSync(keystore, 0o600);
    } catch (error) { if (!fs.existsSync(keystore)) fs.unlinkSync(passwordFile); throw error; }
  }
  const out = path.join(ROOT, 'dist/android-preview', signedName);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const jar = path.join(dir, 'apksigner.jar');
  // The key uses the keystore password. apksigner tries it by default; naming
  // the same one-line file for --key-pass would consume a second line and fail.
  run('java', ['-jar', jar, 'sign', '--ks', keystore, '--ks-key-alias', 'hezhu-preview', '--ks-pass', `file:${passwordFile}`, '--out', out, path.join(dir, apkName)]);
  const verification = run('java', ['-jar', jar, 'verify', '--verbose', '--print-certs', out]);
  const fingerprint = /Signer #1 certificate SHA-256 digest: ([0-9a-f]+)/i.exec(verification)?.[1]?.toLowerCase();
  if (!fingerprint) throw new Error('Signing certificate could not be verified');
  const certificateFile = path.join(signingDir, 'certificate-sha256.txt');
  if (fs.existsSync(certificateFile) && fs.readFileSync(certificateFile, 'utf8').trim() !== fingerprint) throw new Error('Signing certificate unexpectedly changed');
  fs.writeFileSync(certificateFile, fingerprint + '\n', { mode: 0o600 });
  const hash = digest(out);
  fs.writeFileSync(out + '.sha256', `${hash}  ${path.basename(out)}\n`);
  fs.writeFileSync(path.join(path.dirname(out), 'SIGNATURE.txt'), verification);
  fs.writeFileSync(out + '.build.json', JSON.stringify(createProvenance(artifact, path.basename(out), hash, fingerprint), null, 2) + '\n');
  console.log(`Signed and verified installable preview: ${out}`);
  console.log(`SHA-256: ${hash}`);
  console.log('The fixed private signing material remains in the Git-ignored .android-signing/ directory.');
}
if (require.main === module) {
  try { if (!process.argv[2]) throw new Error('Usage: node scripts/sign-android-preview.cjs /absolute/path/to/downloaded-artifact'); sign(process.argv[2]); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { sign, parseBuildMetadata, inspectArtifact, createProvenance };
