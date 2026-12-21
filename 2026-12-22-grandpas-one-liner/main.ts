import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ENTRY_LINE: string =
  "A wrong number asked if I was Brenda. I said no, it's Walt. Anyway, she's praying for my cholesterol and I'm invited to a baptism in Ohio.";

function validateEntry(line: string): void {
  if (line !== line.trim() || line.trim().length === 0) {
    throw new Error("Entry must be non-empty and have no leading or trailing whitespace.");
  }
  if (/[\r\n\u2028\u2029]/.test(line)) {
    throw new Error("Entry must be a single line with no line break characters.");
  }
  // Count Unicode code points (not UTF-16 code units) per entry spec.
  const codePointCount: number = Array.from(line).length;
  if (codePointCount < 1 || codePointCount > 200) {
    throw new Error(`Entry must be 1-200 code points (got ${codePointCount}).`);
  }
}

validateEntry(ENTRY_LINE);

const envOutputDir: string = process.env.MAKEFUN_OUTPUT_DIR?.trim() ?? "";
const outputDir: string = envOutputDir.length > 0 ? envOutputDir : "/output";
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, "entry.txt"), ENTRY_LINE, "utf8");
