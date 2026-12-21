import * as fs from "node:fs";
import * as path from "node:path";

const line: string = "Congrats on the house. Send a pic of the breaker box before I get excited.";

function validate(text: string): void {
  if (text.length === 0) {
    throw new Error("Entry line must not be empty.");
  }
  const codePointCount = Array.from(text).length;
  if (codePointCount > 160) {
    throw new Error(`Entry line exceeds 160 code points (got ${codePointCount}).`);
  }
  if (/[\r\n]/.test(text)) {
    throw new Error("Entry line must not contain a newline.");
  }
  if (text.trim() !== text) {
    throw new Error("Entry line must not have leading or trailing whitespace.");
  }
}

validate(line);

const outputDir: string = process.env.MAKEFUN_OUTPUT_DIR || "/output";
fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, "entry.txt"), line, "utf8");
