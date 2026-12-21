import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const entrySource: string = `// Input:  JSON array of objects on stdin, each with a safe-integer numeric id.
// Output: JSON array on stdout, deduplicated by id (keeping the first record
//         with all fields preserved) and sorted ascending by numeric id.
import { json } from "node:stream/consumers";

function cleanRecords(records) {
  // Single O(n) pass with a Set keeps original object references (no copies).
  const seenIds = new Set();
  const unique = [];

  for (const record of records) {
    if (!seenIds.has(record.id)) {
      seenIds.add(record.id);
      unique.push(record);
    }
  }

  // Direct numeric comparison avoids subtraction overflow on large safe ints.
  unique.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return unique;
}

const records = await json(process.stdin);
const cleaned = cleanRecords(records);
process.stdout.write(JSON.stringify(cleaned) + "\\n");
`;

const outputDir: string = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, "entry.txt"), entrySource, "utf8");
