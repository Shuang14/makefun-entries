import * as fs from 'node:fs';
import * as path from 'node:path';

const MIN_CHARS = 600;
const MAX_CHARS = 950;
const HARD_CAP_CHARS = 1000;
const MIN_LINES = 8;

const RECIPE_CARD: string = [
  'MIDNIGHT CHILI-PEANUT NOODLES | 5 min | Serves 1 | 1 pot, 1 bowl',
  '',
  'INGREDIENTS',
  '- 1 pack (85g) instant ramen (skip seasoning packet)',
  '- 2 tbsp smooth peanut butter + 1 tbsp soy sauce',
  '- 1 tsp rice vinegar + 1 tsp toasted sesame (or neutral) oil',
  '- 1/2 tsp chili flakes + 1/2 tsp sugar + 1/4 tsp garlic powder',
  '- 3 tbsp boiling noodle water',
  '',
  'METHOD',
  '1. Boil 500 ml water (100C/212F) on high. Save 1 tbsp dry ramen crumbs for crunch.',
  '2. In your eating bowl, mix soy, vinegar, sugar, chili flakes, garlic powder, oil, and peanut butter so spices bloom.',
  '3. Boil noodles 2 min 30 sec until springy.',
  '4. Whisk 3 tbsp boiling noodle water into the bowl, 1 tbsp at a time, until glossy.',
  '5. Drain noodles, toss 20 sec to coat, and top with dry crumbs.',
  '',
  'PRO TIP',
  'Add hot water slowly or peanut butter seizes. Swaps: no rice vinegar -> cider vinegar or lemon juice; no peanut butter -> tahini.',
  '',
].join('\n');

function validateCard(card: string): void {
  const charCount: number = card.length;
  const byteCount: number = Buffer.byteLength(card, 'utf8');

  if (charCount < MIN_CHARS || charCount > MAX_CHARS || byteCount > HARD_CAP_CHARS) {
    throw new Error(
      `Card size invalid (${charCount} chars, ${byteCount} bytes; expected ${MIN_CHARS}-${MAX_CHARS} chars, <= ${HARD_CAP_CHARS} bytes).`
    );
  }

  const lines: string[] = card.trimEnd().split('\n');
  if (lines.length < MIN_LINES) {
    throw new Error(
      `Card must be multi-line (found ${lines.length} lines, expected >= ${MIN_LINES}).`
    );
  }

  const requiredSections: readonly string[] = ['INGREDIENTS', 'METHOD', 'PRO TIP'];
  for (const section of requiredSections) {
    if (!lines.includes(section)) {
      throw new Error(`Card is missing required section: ${section}`);
    }
  }
}

function main(): void {
  validateCard(RECIPE_CARD);

  const outputDir: string = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  fs.mkdirSync(outputDir, { recursive: true });

  const outputPath: string = path.join(outputDir, 'entry.txt');
  fs.writeFileSync(outputPath, RECIPE_CARD, 'utf8');
}

main();
