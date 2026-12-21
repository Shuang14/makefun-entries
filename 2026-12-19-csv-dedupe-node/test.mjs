// Test harness: runs main.ts, then runs the produced entry.txt on sample CSVs.
// Usage: node test.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';

const base = new URL('./.test/', import.meta.url).pathname;
rmSync(base, { recursive: true, force: true });
mkdirSync(base + 'build', { recursive: true });

execFileSync('node', ['main.ts'], {
  stdio: 'inherit',
  env: { ...process.env, MAKEFUN_OUTPUT_DIR: base + 'build' },
});
const text = readFileSync(base + 'build/entry.txt', 'utf8');
console.log('entry.txt chars:', text.length);
writeFileSync(base + 'main.mjs', text);

const cases = [
  ['basic', 'h,a\n1,2\n1,2\n3,4\n', 'h,a\n1,2\n3,4\n'],
  ['header only', 'h,a\n', 'h,a\n'],
  ['header only no newline', 'h,a', 'h,a\n'],
  ['no trailing newline', 'h,a\n1\n1\n2', 'h,a\n1\n2\n'],
  // header-like rows in the data are data: kept once, later copies removed
  ['empty lines + header-like row', 'h,a\n1\n\n\n1\nh,a\nh,a\n2\n', 'h,a\n1\n\nh,a\n2\n'],
  ['first data row equals header', 'h\nh\nh\nx\n', 'h\nh\nx\n'],
  ['header only twice', 'h\nh\n', 'h\nh\n'],
  ['crlf', 'h,a\r\n1\r\n1\r\n2\r\n', 'h,a\r\n1\r\n2\r\n'],
  // Only the empty string after the final "\n" is ignored; a real blank row before it is a row.
  ['blank row before final newline', 'h,a\n1\n\n', 'h,a\n1\n\n'],
  ['blank row twice at end', 'h,a\n1\n\n\n', 'h,a\n1\n\n'],
  ['order kept', 'h\nb\na\nb\nc\na\n', 'h\nb\na\nc\n'],
  ['utf8 bytes', 'h\né,ü\né,ü\n', 'h\né,ü\n'],
  ['empty file', '', ''],
];

let fail = 0;
for (const [name, input, expected] of cases) {
  const id = name.replace(/\W+/g, '_');
  const inDir = base + id + '/in', outDir = base + id + '/out';
  mkdirSync(inDir, { recursive: true });
  writeFileSync(inDir + '/' + id + '.in', input);
  execFileSync('node', [base + 'main.mjs'], {
    env: { ...process.env, MAKEFUN_INPUT_DIR: inDir, MAKEFUN_OUTPUT_DIR: outDir },
  });
  const got = readFileSync(outDir + '/' + id + '.out', 'utf8');
  const ok = got === expected;
  if (!ok) fail++;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify({ got, expected }));
}

// Speed: ~1M rows, 50% duplicates
const rows = ['id,name,val'];
for (let n = 0; n < 1_000_000; n++) rows.push(`${n % 500_000},name${n % 500_000},${(n % 500_000) * 7}`);
mkdirSync(base + 'big/in', { recursive: true });
writeFileSync(base + 'big/in/big.in', rows.join('\n') + '\n');
const t = performance.now();
execFileSync('node', [base + 'main.mjs'], {
  env: { ...process.env, MAKEFUN_INPUT_DIR: base + 'big/in', MAKEFUN_OUTPUT_DIR: base + 'big/out' },
});
const big = readFileSync(base + 'big/out/big.out', 'latin1');
console.log('big: 1,000,001 lines ->', big.split('\n').length - 1, 'lines in', Math.round(performance.now() - t), 'ms');

console.log(fail ? fail + ' FAILED' : 'all passed');
process.exit(fail ? 1 : 0);
