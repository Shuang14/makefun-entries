import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LINE =
  "Quick update: the soil has started pulling away from the pot, and after a week of this I'm helping it pack.";

const MAX_CHARS = 160;

function validate(line: string): void {
  if (line.trim().length === 0) throw new Error("Line is empty");
  if (/[\r\n\u2028\u2029]/.test(line)) throw new Error("Line must be a single line");
  if (line !== line.trim()) throw new Error("Line has leading/trailing whitespace");
  if (line.length > MAX_CHARS) {
    throw new Error(`Line is ${line.length} chars, cap is ${MAX_CHARS}`);
  }
  // Exactly one sentence: sentence-ending punctuation only once, at the very end.
  const enders = line.match(/[.!?]+/g) ?? [];
  if (enders.length !== 1 || !/[.!?]$/.test(line)) {
    throw new Error("Line must be exactly one sentence ending with one terminal mark");
  }
}

validate(LINE);

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.txt"), LINE, "utf8");
