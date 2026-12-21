import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ENTRY_LINE: string =
  "Your Honor, I didn't make him late; he hasn't washed my pillowcase since he moved in, so it's a miracle he peeled his face off me before noon.";

function validateLine(line: string): string {
  if (line !== line.trim()) {
    throw new Error("Entry line must be trimmed with no leading or trailing whitespace.");
  }
  if (/[\r\n]/.test(line)) {
    throw new Error("Entry line must be a single line with no newlines.");
  }
  if (line.length < 1 || line.length > 160) {
    throw new Error(`Entry line must be 1-160 characters (got ${line.length}).`);
  }
  if (/^["'“”‘’]|["'“”‘’]$/.test(line)) {
    throw new Error("Entry line must not have surrounding quotes.");
  }
  if (!/[.!?]$/.test(line)) {
    throw new Error("Entry line must end with terminal punctuation.");
  }
  if (/[.!?]\s+\S/.test(line)) {
    throw new Error("Entry line must be a single sentence.");
  }
  return line;
}

function main(): void {
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  const validated = validateLine(ENTRY_LINE);

  mkdirSync(outputDir, { recursive: true });
  const outputPath = join(outputDir, "entry.txt");
  writeFileSync(outputPath, validated, "utf8");
}

main();
