// Final verification: fresh output dir -> main.ts -> entry.txt -> run judged program on two samples.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';

const base = new URL('./.verify/', import.meta.url).pathname;
rmSync(base, { recursive: true, force: true });
mkdirSync(base + 'dup/in', { recursive: true });
mkdirSync(base + 'hdr/in', { recursive: true });

execFileSync('node', ['main.ts'], { stdio: 'inherit', env: { ...process.env, MAKEFUN_OUTPUT_DIR: base + 'fresh/out' } });
const text = readFileSync(base + 'fresh/out/entry.txt', 'utf8');
console.log('entry.txt chars:', text.length, text.length >= 1 && text.length <= 1000 ? '(within 1-1000)' : '(OUT OF RANGE)');
writeFileSync(base + 'main.mjs', text);

const run = (dir, id, input, expected) => {
  writeFileSync(base + dir + '/in/' + id + '.in', input);
  execFileSync('node', [base + 'main.mjs'], {
    env: { ...process.env, MAKEFUN_INPUT_DIR: base + dir + '/in', MAKEFUN_OUTPUT_DIR: base + dir + '/out' },
  });
  const got = readFileSync(base + dir + '/out/' + id + '.out', 'utf8');
  console.log(got === expected ? 'PASS' : 'FAIL', dir, JSON.stringify(got));
  return got === expected;
};

const a = run('dup', 'sample1', 'id,name\n1,a\n2,b\n1,a\n1,a\n3,c\n2,b\n4,d\n3,c', 'id,name\n1,a\n2,b\n3,c\n4,d\n');
const b = run('hdr', 'sample2', 'id,name\n', 'id,name\n');
process.exit(a && b ? 0 : 1);
