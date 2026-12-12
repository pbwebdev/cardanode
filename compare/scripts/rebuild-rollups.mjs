// Rebuilds the hourly rollup rows from the stored samples, using the same pure
// computeHourly code as the Worker. Run it after changing rollup maths.
//
// Usage (from the compare/ folder):
//   node scripts/rebuild-rollups.mjs --local|--remote [--label amaru|classic|all] [--apply] [--out file.sql]
//
// Without --apply it only reads the samples and writes the SQL file (a dry run).
// With --apply it then runs that file against the database.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeHourly, HOURLY_COLUMNS } from '../src/lib/rollup.js';
import { NODE_ORDER } from '../src/lib/config.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DB_NAME = 'cardanode-compare';
const PAGE = 4000;       // samples read per query
const ROWS_PER_INSERT = 40; // hourly rows per INSERT statement (31 columns each)

function parseArgs(argv) {
  const a = { target: null, label: 'all', apply: false, out: null };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--local' || x === '--remote') a.target = x;
    else if (x === '--apply') a.apply = true;
    else if (x === '--label') a.label = argv[++i];
    else if (x === '--out') a.out = argv[++i];
    else throw new Error(`Unknown argument: ${x}`);
  }
  if (!a.target) throw new Error('Give --local or --remote.');
  if (a.label !== 'all' && !NODE_ORDER.includes(a.label)) throw new Error(`Label must be one of: ${NODE_ORDER.join(', ')}, all.`);
  return a;
}

function wrangler(args) {
  return execFileSync('npx', ['wrangler', 'd1', 'execute', DB_NAME, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function query(target, sql) {
  const out = wrangler([target, '--json', '--command', sql]);
  const start = out.indexOf('[');
  const parsed = JSON.parse(out.slice(start));
  return parsed[0].results;
}

// Every sample of one label in ts order, read page by page. The label has
// already been checked against the known labels, so it is safe in the SQL text.
function readAllSamples(target, label) {
  const all = [];
  let last = 0;
  for (;;) {
    const rows = query(target, `SELECT * FROM samples WHERE label='${label}' AND ts>${last} ORDER BY ts LIMIT ${PAGE}`);
    if (rows.length === 0) break;
    all.push(...rows);
    last = rows[rows.length - 1].ts;
    if (rows.length < PAGE) break;
  }
  return all;
}

const lit = (v) => (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? 'NULL' : String(v));

function buildSql(label, rows) {
  const lines = [`DELETE FROM hourly WHERE label='${label}';`];
  const cols = `label, ${HOURLY_COLUMNS.join(', ')}`;
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    const values = rows
      .slice(i, i + ROWS_PER_INSERT)
      .map((r) => `('${label}', ${HOURLY_COLUMNS.map((c) => lit(r[c])).join(', ')})`);
    lines.push(`INSERT OR REPLACE INTO hourly (${cols}) VALUES\n${values.join(',\n')};`);
  }
  return lines.join('\n') + '\n';
}

const args = parseArgs(process.argv.slice(2));
const labels = args.label === 'all' ? NODE_ORDER : [args.label];
const outDir = join(ROOT, '.wrangler');
mkdirSync(outDir, { recursive: true });

for (const label of labels) {
  const samples = readAllSamples(args.target, label);
  const rows = computeHourly(label, samples);
  const file = args.out && labels.length === 1 ? resolve(args.out) : join(outDir, `rebuild-rollups-${label}.sql`);
  writeFileSync(file, buildSql(label, rows));
  console.log(`${label}: ${samples.length} samples, ${rows.length} hourly rows, SQL written to ${file}`);
  if (args.apply) {
    wrangler([args.target, '--file', file]);
    console.log(`${label}: applied to ${args.target.slice(2)} database`);
  } else {
    console.log(`${label}: dry run, not applied (add --apply)`);
  }
}
