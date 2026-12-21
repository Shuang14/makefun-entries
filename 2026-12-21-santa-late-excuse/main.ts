import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MAX_CHARS = 140;
// Santa's doorstep excuse for a late delivery; must stay a single line within MAX_CHARS.
const EXCUSE =
  "Sorry I'm late—Mrs Claus banned plastic at midnight, so I spent four hours whittling you this PlayStation.";

const codePointLength = [...EXCUSE].length;
if (
  codePointLength < 1 ||
  codePointLength > MAX_CHARS ||
  EXCUSE.includes("\n") ||
  EXCUSE.includes("\r") ||
  EXCUSE !== EXCUSE.trim()
) {
  throw new Error("Invalid excuse line");
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.txt"), EXCUSE, "utf8");
