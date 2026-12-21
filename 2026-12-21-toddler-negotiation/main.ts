import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const line: string =
  "I can't eat my green beans, what if I get too strong and break my bed when I jump on it?";

if (line.length > 120) {
  throw new Error(`Line exceeds 120 characters (${line.length})`);
}
if (/[\r\n]/.test(line)) {
  throw new Error("Line must not contain a newline");
}
if (line !== line.trim()) {
  throw new Error("Line must not have leading or trailing spaces");
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.txt"), line, "utf8");
