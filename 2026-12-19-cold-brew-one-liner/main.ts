import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_LENGTH: number = 180;
const DEFAULT_OUTPUT_DIR: string = "/output";
const OUTPUT_FILE: string = "entry.txt";

const RECIPE_LINE: string =
  "Grind 100g coffee coarse like raw sugar. In a 1L jar, stir in 600g cool filtered water; seal, steep 16h on counter. Filter via rinsed paper; never press. Serve 1:1 with water/milk.";

function validateLine(line: string, maxChars: number): void {
  if (typeof line !== "string" || line.trim().length === 0) {
    throw new Error("Invalid recipe: line must be a non-empty string.");
  }
  if (/[\r\n\u2028\u2029]/.test(line)) {
    throw new Error("Invalid recipe: must be a single line with no line breaks.");
  }
  if (/[\x00-\x1F\x7F]/.test(line)) {
    throw new Error("Invalid recipe: contains disallowed control characters.");
  }
  const codePointLength: number = [...line].length;
  if (line.length > maxChars || codePointLength > maxChars) {
    throw new Error(
      `Invalid recipe: length ${Math.max(line.length, codePointLength)} exceeds cap of ${maxChars}.`,
    );
  }
}

function main(): void {
  validateLine(RECIPE_LINE, MAX_LENGTH);

  const envOutputDir: string | undefined = process.env.MAKEFUN_OUTPUT_DIR;
  const outputDir: string =
    envOutputDir !== undefined && envOutputDir.length > 0
      ? envOutputDir
      : DEFAULT_OUTPUT_DIR;

  mkdirSync(outputDir, { recursive: true });
  const outputPath: string = join(outputDir, OUTPUT_FILE);
  writeFileSync(outputPath, RECIPE_LINE, { encoding: "utf8" });
}

main();
