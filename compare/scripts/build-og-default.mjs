// Makes src/static/og-default.png (the static fallback card) with the same
// template the Worker uses. Run from compare/: node scripts/build-og-default.mjs
// For a local check of a live style card, pass an output path, a summary JSON
// path and a date: node scripts/build-og-default.mjs out.png summary.json 2026-12-12
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ImageResponse } from '@cf-wasm/og/node';
import { buildCard, DEFAULT_SUMMARY, OG_WIDTH, OG_HEIGHT, OG_FONT_FILES } from '../src/lib/og-template.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FONT_DIRS = {
  Poppins: join(HERE, '../node_modules/@fontsource/poppins/files'),
  Mulish: join(HERE, '../node_modules/@fontsource/mulish/files'),
};
const fonts = OG_FONT_FILES.map((f) => ({
  name: f.name, weight: f.weight, style: 'normal', data: readFileSync(join(FONT_DIRS[f.name], f.file)),
}));

const [outArg, summaryPath, date] = process.argv.slice(2);
const out = outArg || join(HERE, '../src/static/og-default.png');
const card = summaryPath
  ? buildCard(JSON.parse(readFileSync(summaryPath, 'utf8')), date, 'live')
  : buildCard(DEFAULT_SUMMARY, '', 'default');
const res = await ImageResponse.async(card, { width: OG_WIDTH, height: OG_HEIGHT, format: 'png', fonts });
const png = new Uint8Array(await res.arrayBuffer());
writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
