import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_LENGTH: number = 180;

const ENTRY_LINE: string =
  "Not to stir the pot at 2 AM, but one of you just opened me for the fourth time, stood barefoot in my light staring straight at Mom's leftover meatloaf, and chose hunger.";

function validateLine(line: string): string {
  if (typeof line !== "string" || line.trim().length === 0) {
    throw new Error("Entry must be a non-empty string.");
  }
  if (line !== line.trim()) {
    throw new Error("Entry must not contain leading or trailing whitespace.");
  }
  if (/[\r\n]/.test(line)) {
    throw new Error("Entry must be a single line with no newline characters.");
  }
  if (line.length > MAX_LENGTH) {
    throw new Error(`Entry exceeds ${MAX_LENGTH} characters (got ${line.length}).`);
  }
  const sentenceTerminators: RegExpMatchArray | null = line.match(/[.!?]+/g);
  if (!sentenceTerminators || sentenceTerminators.length !== 1 || !/[.!?]$/.test(line)) {
    throw new Error("Entry must be exactly one sentence ending with terminal punctuation.");
  }
  return line;
}

function main(): void {
  const validated: string = validateLine(ENTRY_LINE);
  const rawDir: string | undefined = process.env.MAKEFUN_OUTPUT_DIR;
  const outputDir: string = rawDir && rawDir.trim().length > 0 ? rawDir : "/output";
  mkdirSync(outputDir, { recursive: true });
  const outputPath: string = join(outputDir, "entry.txt");
  writeFileSync(outputPath, validated, "utf8");
}

main();
