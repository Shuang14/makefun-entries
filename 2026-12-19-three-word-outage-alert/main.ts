import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const line = "Disk Is Full (of logs complaining the disk is full)";
const dir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "entry.txt"), line, "utf8");
