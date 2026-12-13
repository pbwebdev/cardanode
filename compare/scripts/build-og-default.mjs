// Makes src/static/og-default.png (the static fallback card) with the same
// template the Worker uses. Run from compare/: node scripts/build-og-default.mjs
// For a local check of a live style card, pass an output path, the 7d summary
// and 7d series JSON (from /api/summary?range=7d and /api/series?range=7d) and
// a date: node scripts/build-og-default.mjs out.png summary.json series.json 2026-12-14
// The ledger lines come from LEDGER in src/lib/config.js. To check the layout
// for a ledger change at another time, pass that time as a fifth argument
// (ISO UTC): node scripts/build-og-default.mjs out.png summary.json series.json 2026-12-14 2026-12-13T09:00:00Z
// That is a layout check only: the figures are whatever the readings were.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ImageResponse } from '@cf-wasm/og/node';
import { buildCard, DEFAULT_CARD, OG_WIDTH, OG_HEIGHT, OG_FONT_FILES } from '../src/lib/og-template.js';
import { cardFigures } from '../src/lib/card.js';
import { LEDGER } from '../src/lib/config.js';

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
  let ledger = LEDGER;
  if (extra) {
    const at = new Date(Date.parse(extra) + 20 * 60 * 1000).toISOString();
    ledger = { ...LEDGER, classic: [LEDGER.classic[0], { from: extra, settled: at, value: 'on disk (LSM)' }] };
  }
  const figures = cardFigures(JSON.parse(readFileSync(summaryPath, 'utf8')), JSON.parse(readFileSync(seriesPath, 'utf8')), ledger);
  tree = buildCard(figures, date, 'live');
} else {
  tree = buildCard(DEFAULT_CARD, '', 'default');
}
const res = await ImageResponse.async(tree, { width: OG_WIDTH, height: OG_HEIGHT, format: 'png', fonts });
const png = new Uint8Array(await res.arrayBuffer());
writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
