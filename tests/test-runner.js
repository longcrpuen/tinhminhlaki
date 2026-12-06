const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const testFiles = fs
  .readdirSync(__dirname)
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => path.join('tests', name));

if (testFiles.length === 0) {
  console.error('No *.test.js files found in tests/');
  process.exit(1);
}

const res = spawnSync(process.execPath, ['--test', ...testFiles], {
  cwd: ROOT_DIR,
  encoding: 'utf8'
});

if (res.stdout) process.stdout.write(res.stdout);
if (res.stderr) process.stderr.write(res.stderr);

const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
const counts = Array.from(combined.matchAll(/\[ASSERTION_COUNT\]\s+\S+:\s+(\d+)/g)).map((m) => Number(m[1]));
const totalAssertions = counts.reduce((sum, n) => sum + n, 0);

console.log('\n========================================');
console.log(`TOTAL MODULAR ASSERTIONS: ${totalAssertions} across ${testFiles.length} suites`);
console.log('========================================');

if (res.error) {
  console.error(res.error);
  process.exit(1);
}
process.exit(res.status === null ? 1 : res.status);
