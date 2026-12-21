// Writes the judged program (main.mjs text) to $MAKEFUN_OUTPUT_DIR/entry.txt (default /output).
//
// Judged program design:
// - Finds the single *.in file in $MAKEFUN_INPUT_DIR (default /input); writes <same basename>.out
//   to $MAKEFUN_OUTPUT_DIR (default /output), creating the directory if needed.
// - Split on "\n" only. Lines are compared whole, so CRLF files work byte-for-byte:
//   the "\r" stays part of each line and is preserved (a line "x\r" differs from "x").
// - One trailing empty line (file ending in "\n") is dropped; every output line gets "\n",
//   so a missing final newline is added.
// - The header is line 1: always printed first, unchanged, and NOT part of the dedupe set.
//   Only data rows are deduplicated among themselves, so a data row equal to the header is
//   kept once (its first occurrence among data rows).
// - Empty lines in the middle are ordinary rows: the first one is kept, later ones removed.
// - latin1 I/O: byte-exact round trip for any encoding, and faster than utf8 decoding.
import { mkdirSync, writeFileSync } from 'node:fs';

const program = String.raw`import{readdirSync as d,readFileSync as r,writeFileSync as w,mkdirSync as k}from'fs'
const e=process.env,i=e.MAKEFUN_INPUT_DIR||'/input',o=e.MAKEFUN_OUTPUT_DIR||'/output'
// the single *.in file
const f=d(i).find(x=>x.endsWith('.in'))
// latin1 = byte-exact; split on \n only, so CRLF rows keep their \r
const l=r(i+'/'+f,'latin1').split('\n'),s=new Set
l.at(-1)||l.pop() // ignore one trailing empty line
k(o,{recursive:true})
// header (n=0) always kept, outside the set; data rows (blank ones too) keep first occurrence
w(o+'/'+f.slice(0,-3)+'.out',l.filter((x,n)=>!n||!s.has(x)&&s.add(x)).map(x=>x+'\n').join(''),'latin1')`;

if (program.length < 1 || program.length > 1000) throw new Error('program length ' + program.length);
const out = process.env.MAKEFUN_OUTPUT_DIR || '/output';
mkdirSync(out, { recursive: true });
writeFileSync(out + '/entry.txt', program);
console.log('entry.txt written, chars:', program.length);
