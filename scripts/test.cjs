const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    fileName: filename,
  });
  module._compile(output.outputText, filename);
};

if (require.main === module) {
  const testFiles = fs.readdirSync(path.resolve(__dirname, '../tests'))
    .filter((file) => file.endsWith('.test.cjs'))
    .map((file) => path.resolve(__dirname, '../tests', file));
  if (!testFiles.length) throw new Error('No domain tests found');
  const result = spawnSync(process.execPath, ['--require', __filename, '--test', ...testFiles], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
