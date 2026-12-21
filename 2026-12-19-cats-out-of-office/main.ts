import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LIMIT = 200;
const line = `Out of office: my human is on "vacation," a hostage situation. Your email was knocked off the desk, eye contact maintained. Urgent? Stare at the empty bowl; that's our escalation process.`.trim();

if (/[\r\n]/.test(line) || [...line].length > LIMIT) {
  throw new Error(`Invalid line (length ${[...line].length})`);
}

const dir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "entry.txt"), line, "utf8");
