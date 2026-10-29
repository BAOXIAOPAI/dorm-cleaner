const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');

function run(command, args, env) {
  const result = spawnSync(command, args, { encoding: 'utf8', env: env || process.env });
  if (result.status !== 0) throw new Error(result.stderr || result.error?.message || `${command} failed`);
  return result.stdout;
}

function sign(directory) {
  const dir = path.resolve(directory);
  const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n');
  const verified = [];
  for (const line of sums) {
    const match = /^([0-9a-f]{64})  ([A-Za-z0-9._-]+)$/.exec(line);
    if (!match) throw new Error('Unexpected artifact checksum format');
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, match[2]))).digest('hex');
    if (actual !== match[1]) throw new Error(`Artifact checksum mismatch: ${match[2]}`);
    verified.push(match[2]);
  }
  const apkName = verified.find(name => /^hezhu-android-unsigned-.*\.apk$/.test(name));
  if (!apkName || !verified.includes('apksigner.jar')) throw new Error('APK or official signing tool is missing');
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
  const version = require('../package.json').version;
  const out = path.join(ROOT, 'dist/android-preview', `hezhu-${version}-preview.apk`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const jar = path.join(dir, 'apksigner.jar');
  run('java', ['-jar', jar, 'sign', '--ks', keystore, '--ks-key-alias', 'hezhu-preview', '--ks-pass', `file:${passwordFile}`, '--key-pass', `file:${passwordFile}`, '--out', out, path.join(dir, apkName)]);
  const verification = run('java', ['-jar', jar, 'verify', '--verbose', '--print-certs', out]);
  const fingerprint = /Signer #1 certificate SHA-256 digest: ([0-9a-f]+)/i.exec(verification)?.[1]?.toLowerCase();
  if (!fingerprint) throw new Error('Signing certificate could not be verified');
  const certificateFile = path.join(signingDir, 'certificate-sha256.txt');
  if (fs.existsSync(certificateFile) && fs.readFileSync(certificateFile, 'utf8').trim() !== fingerprint) throw new Error('Signing certificate unexpectedly changed');
  fs.writeFileSync(certificateFile, fingerprint + '\n', { mode: 0o600 });
  const hash = crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex');
  fs.writeFileSync(out + '.sha256', `${hash}  ${path.basename(out)}\n`);
  fs.writeFileSync(path.join(path.dirname(out), 'SIGNATURE.txt'), verification);
  console.log(`Signed and verified installable preview: ${out}`);
  console.log(`SHA-256: ${hash}`);
  console.log('The fixed private signing material remains in the Git-ignored .android-signing/ directory.');
}
if (require.main === module) {
  try { if (!process.argv[2]) throw new Error('Usage: node scripts/sign-android-preview.cjs /absolute/path/to/downloaded-artifact'); sign(process.argv[2]); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { sign };
