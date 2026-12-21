import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const line = "I open the fridge at midnight, see nothing I want, close it, and reopen it ninety seconds later, in case the food was just shy.";
const dir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "entry.txt"), line, "utf8");
