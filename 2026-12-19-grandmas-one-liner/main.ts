import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const line = "Honey my phone said STORAGE FULL so I deleted your graduation. Kept the 400 of Pickles in the sink. Love, Grandma";
if ([...line].length > 120 || /[\r\n]/.test(line) || line !== line.trim()) throw new Error("invalid line");
const dir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "entry.txt"), line, "utf8");
