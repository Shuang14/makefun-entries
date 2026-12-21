import fs from "node:fs";
import path from "node:path";

const REQUIRED_NOTES: readonly string[] = [
  "almond",
  "coffee",
  "tuberose",
  "jasmine sambac",
  "tonka bean",
  "cacao",
  "vanilla",
];

const FORBIDDEN_NOTES: readonly string[] = [
  "bergamot",
  "lemon",
  "citrus",
  "orange",
  "rose",
  "musk",
  "sandalwood",
  "cedar",
  "wood",
  "amber",
  "cinnamon",
  "spice",
  "praline",
  "patchouli",
  "fruit",
];

const RECIPE: string = [
  "Good Girl Inspired-By: Kitchen Perfumery (30.00 g, not a clone)",
  "Formula (cosmetic-grade absolutes/fragrance oils; use cosmetic almond fragrance oil, NEVER bitter almond essential oil):",
  "Base: tonka bean 0.80 g, vanilla 0.95 g, cacao 0.60 g",
  "Heart: jasmine sambac 1.10 g, tuberose 1.00 g",
  "Opening: almond 0.55 g, coffee 0.40 g",
  "Carrier: perfumer's alcohol (ethanol) 24.60 g",
  "Total: 30.00 g (18% parfum: 5.40 g oils, 24.60 g alcohol)",
  "",
  "Mix (0.01 g scale, clean glass, no heat/flame):",
  "1. Tare glass (zero each oil); weigh base first, swirl.",
  "2. Add florals; swirl.",
  "3. Add almond, coffee; swirl.",
  "4. Add alcohol slowly, swirling; cap tight.",
  "",
  "Macerate & cure: Sealed dark glass, cool dark place, 4 weeks. Shake daily week 1, weekly after; rest 3 days. Strain through plain coffee filter if cloudy.",
  "",
  "Safety: Flammable alcohol; keep from flame. Do not ingest; avoid eyes/broken skin. Patch test: dilute 1 drop in 4 drops alcohol, dab inner elbow/wrist; wait 24-48 hours; stop and wash off if irritated.",
].join("\n");

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractNoteGrams(text: string, note: string): number {
  const pattern = new RegExp(`\\b${escapeRegex(note)}\\s+(\\d+(?:\\.\\d+)?)\\s*g\\b`, "i");
  const match = text.match(pattern);
  if (!match) {
    throw new Error(`Recipe is missing a grams figure for note: ${note}`);
  }
  return Number.parseFloat(match[1]);
}

function extractLineGrams(text: string, label: string): number {
  const pattern = new RegExp(`${escapeRegex(label)}[^\\n]*?(\\d+(?:\\.\\d+)?)\\s*g\\b`, "i");
  const match = text.match(pattern);
  if (!match) {
    throw new Error(`Recipe is missing a grams figure for: ${label}`);
  }
  return Number.parseFloat(match[1]);
}

function validateRecipe(text: string): void {
  if (text.length < 900 || text.length > 990) {
    throw new Error(
      `Recipe length ${text.length} is outside required 900-990 character range.`
    );
  }

  const lower = text.toLowerCase();

  let oilsTotal = 0;
  for (const note of REQUIRED_NOTES) {
    if (!lower.includes(note)) {
      throw new Error(`Recipe is missing required note: ${note}`);
    }
    oilsTotal += extractNoteGrams(text, note);
  }

  for (const forbidden of FORBIDDEN_NOTES) {
    if (new RegExp(`\\b${escapeRegex(forbidden)}\\b`, "i").test(lower)) {
      throw new Error(`Recipe contains forbidden scent note: ${forbidden}`);
    }
  }

  const alcoholGrams = extractLineGrams(text, "perfumer's alcohol");
  const batchTotal = extractLineGrams(text, "Total:");
  const sum = Math.round((oilsTotal + alcoholGrams) * 100) / 100;
  if (Math.abs(sum - batchTotal) > 0.001) {
    throw new Error(
      `Formula grams sum (${sum.toFixed(2)} g) does not match Total (${batchTotal.toFixed(2)} g).`
    );
  }

  if (!/\bpatch\b/i.test(text)) {
    throw new Error("Recipe is missing the word 'patch'.");
  }

  if (!/\bmacerate\b/i.test(text) || !/\bcure\b/i.test(text)) {
    throw new Error("Recipe must mention both macerate and cure.");
  }

  if (!/\b\d+\s+weeks?\b/i.test(text)) {
    throw new Error("Recipe is missing curing time in weeks.");
  }
}

function main(): void {
  validateRecipe(RECIPE);

  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  fs.mkdirSync(outputDir, { recursive: true });

  const outputPath = path.join(outputDir, "entry.txt");
  fs.writeFileSync(outputPath, RECIPE, "utf8");
}

main();
