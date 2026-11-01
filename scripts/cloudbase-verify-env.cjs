const fs = require('node:fs');
const path = require('node:path');

function verificationEnv() {
  const file = path.resolve(__dirname, '../.env.cloudbase-verify.local');
  const values = fs.existsSync(file) ? Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter(line => line && !line.startsWith('#')).map(line => {
      const index = line.indexOf('=');
      if (index < 1) throw new Error('Invalid verification env file');
      return [line.slice(0, index), line.slice(index + 1)];
    })) : {};
  const env = { ...process.env, ...values };
  const business = env.EXPO_PUBLIC_CLOUDBASE_BUSINESS === '1';
  if ((!business && env.EXPO_PUBLIC_CLOUDBASE_VERIFY !== '1')
    || env.EXPO_PUBLIC_CLOUDBASE_ENV_ID !== 'susu-example-project'
    || !env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY) throw new Error('Independent CloudBase verification configuration required');
  const claims = JSON.parse(Buffer.from(env.EXPO_PUBLIC_CLOUDBASE_PUBLISHABLE_KEY.split('.')[1], 'base64url').toString());
  if (claims.role !== 'anon' || claims.sub !== 'anon' || claims.aud !== env.EXPO_PUBLIC_CLOUDBASE_ENV_ID) {
    throw new Error('Only the target environment Publishable Key may enter a verification build');
  }
  // Disable dotenv so an existing Supabase .env.local cannot bleed into the verification build.
  return { ...env, EXPO_PUBLIC_CLOUDBASE_VERIFY: business ? '0' : '1', EXPO_NO_DOTENV: '1', EXPO_PUBLIC_SUPABASE_URL: '', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' };
}
module.exports = { verificationEnv };

if (require.main === module) {
  const { spawnSync } = require('node:child_process');
  const args = process.argv.slice(2);
  if (!args.length) throw new Error('Pass an Expo command, e.g. start --web --host lan');
  // Expo 52's production Babel cache can retain inlined EXPO_PUBLIC values
  // when switching from the normal build in this same checkout.
  if (['start', 'export'].includes(args[0]) && !args.includes('--clear')) args.push('--clear');
  const result = spawnSync(process.execPath, [require.resolve('expo/bin/cli'), ...args], {
    env: verificationEnv(), stdio: 'inherit', cwd: path.resolve(__dirname, '..'),
  });
  process.exit(result.status ?? 1);
}
