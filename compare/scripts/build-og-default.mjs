// Makes src/static/og-default.png (the static fallback card) with the same
// template the Worker uses. Run from compare/: node scripts/build-og-default.mjs
// For a local check of a live style card, pass an output path, the 7d summary
// and 7d series JSON (from /api/summary?range=7d and /api/series?range=7d) and
// a date: node scripts/build-og-default.mjs out.png summary.json series.json 2026-12-14
// Add a fifth argument, e.g. 'ledger', to preview the card with ledger lines.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ImageResponse } from '@cf-wasm/og/node';
import { buildCard, DEFAULT_CARD, OG_WIDTH, OG_HEIGHT, OG_FONT_FILES } from '../src/lib/og-template.js';
import { cardFigures } from '../src/lib/card.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FONT_DIRS = {
  Poppins: join(HERE, '../node_modules/@fontsource/poppins/files'),
  Mulish: join(HERE, '../node_modules/@fontsource/mulish/files'),
};
const fonts = OG_FONT_FILES.map((f) => ({
  name: f.name, weight: f.weight, style: 'normal', data: readFileSync(join(FONT_DIRS[f.name], f.file)),
}));

const [outArg, summaryPath, seriesPath, date, extra] = process.argv.slice(2);
const out = outArg || join(HERE, '../src/static/og-default.png');
let tree;
if (summaryPath) {
  const figures = cardFigures(JSON.parse(readFileSync(summaryPath, 'utf8')), JSON.parse(readFileSync(seriesPath, 'utf8')));
  if (extra === 'ledger') {
    figures.nodes.classic.ledger = 'in memory';
    figures.nodes.amaru.ledger = 'on disk (LSM)';
  }
  tree = buildCard(figures, date, 'live');
} else {
  tree = buildCard(DEFAULT_CARD, '', 'default');
}
const res = await ImageResponse.async(tree, { width: OG_WIDTH, height: OG_HEIGHT, format: 'png', fonts });
const png = new Uint8Array(await res.arrayBuffer());
writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
