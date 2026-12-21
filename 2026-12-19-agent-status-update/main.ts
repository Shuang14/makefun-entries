import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LINE: string =
  "Day three: after renaming every file and re-reading your request nine times, I traced the delay to its root cause, me saying it would take five minutes.";

const CAP = 160;

function validate(line: string): void {
  if (/[\r\n]/.test(line)) throw new Error("line must be a single line");
  if (line.trim() !== line || line.length === 0) throw new Error("line must be non-empty and trimmed");
  if (line.length > CAP) throw new Error(`line is ${line.length} chars, cap is ${CAP}`);
  if (/[.!?]\s+\S/.test(line)) throw new Error("line must be exactly one sentence");
  if (!/[.!?]$/.test(line)) throw new Error("line must end with sentence punctuation");
}

validate(LINE);

const dir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "entry.txt"), LINE, "utf8");
