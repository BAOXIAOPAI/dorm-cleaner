const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const sources = ['cloudbase/functions/notification-worker/worker.ts', 'supabase/functions/_shared/pushCore.ts'];
const checked = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'commonjs', '--lib', 'ES2022,DOM', ...sources], { cwd: root, stdio: 'inherit' });
if (checked.status !== 0) process.exit(checked.status ?? 1);
const target = path.join(root, 'dist/cloudbase-functions/susu-notifications');
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(target, { recursive: true });
for (const source of sources) {
  const text = fs.readFileSync(path.join(root, source), 'utf8').replaceAll('../../../supabase/functions/_shared/pushCore', './pushCore');
  const output = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, strict: true } });
  fs.writeFileSync(path.join(target, path.basename(source, '.ts') + '.js'), output.outputText);
}
for (const file of ['index.js', 'package.json']) fs.copyFileSync(path.join(root, 'cloudbase/functions/notification-worker', file), path.join(target, file));
console.log('Notification worker typechecked and packaged: dist/cloudbase-functions/susu-notifications');
