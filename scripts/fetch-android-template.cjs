const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, timingSafeEqual } = require('node:crypto');

// Keep prebuild independent of the CLI's network/template resolution path.
// Both the package metadata and tarball come from the official npm registry.
(async () => {
  const response = await fetch('https://registry.npmjs.org/expo-template-bare-minimum/52.0.79', { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Template metadata download failed (${response.status})`);
  const metadata = await response.json();
  if (metadata.version !== '52.0.79' || !metadata.dist.integrity?.startsWith('sha512-') || new URL(metadata.dist.tarball).hostname !== 'registry.npmjs.org') throw new Error('Unexpected Android template metadata');
  const tarball = await fetch(metadata.dist.tarball, { signal: AbortSignal.timeout(60000) });
  if (!tarball.ok) throw new Error(`Template download failed (${tarball.status})`);
  const bytes = Buffer.from(await tarball.arrayBuffer());
  const expected = Buffer.from(metadata.dist.integrity.slice(7), 'base64');
  const actual = createHash('sha512').update(bytes).digest();
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new Error('Android template integrity mismatch');
  const output = path.resolve(__dirname, '../dist/build-cache');
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(path.join(output, 'expo-template-52.0.79.tgz'), bytes);
  console.log('Downloaded and integrity-verified Expo SDK 52 Android template.');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
