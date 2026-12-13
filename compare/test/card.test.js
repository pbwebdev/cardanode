import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFigures } from '../src/lib/card.js';
import { buildCard, DEFAULT_CARD, fmtGb, fmtCores, fmtPct } from '../src/lib/og-template.js';

const spec = (price, cpu, ram, disk) => ({ price_usd_month: price, cpu, ram_gb: ram, disk_gb: disk });

const summary = {
  from: 100, to: 200,
  nodes: {
    classic: { name: 'Classic', software: 'cardano-node', version: '11.1.3', spec: spec(96, 6, 16, 320), stats: { delay: { within1_pct: 98.9 } } },
    amaru: { name: 'Amaru', software: 'Amaru', version: '10.11.20261210', spec: spec(24, 2, 4, 80), stats: { delay: { within1_pct: 99.3 } } },
  },
};

// Classic has 5 outage hours at 0.15 GB among normal hours near 13.7 GB.
const series = {
  nodes: {
    classic: { rss_gb: [13.7, 13.75, 13.8, 0.15, 0.15, 0.15, 0.15, 0.15, 13.7, 13.76, 13.75, 13.74, null], cpu: [0.04, 0.05, 0.04, 0.9, 0.9, 0.9, 0.9, 0.9, 0.04, 0.04, 0.05, 0.04, null] },
    amaru: { rss_gb: [0.3, 0.36, 0.4], cpu: [0.017, 0.016, 0.018] },
  },
};

// Every string in a satori tree.
function strings(node, out = []) {
  if (typeof node === 'string') out.push(node);
  else if (Array.isArray(node)) node.forEach((n) => strings(n, out));
  else if (node && node.props) strings(node.props.children, out);
  return out;
}

test('card figures: hourly medians shrug off a few outage hours', () => {
  const c = cardFigures(summary, series);
  assert.equal(c.nodes.classic.rss_gb, 13.7);
  assert.equal(c.nodes.classic.cpu_cores, 0.05);
  assert.equal(c.nodes.classic.hours, 12);
  assert.equal(c.nodes.classic.within1_pct, 98.9);
  assert.equal(c.nodes.amaru.rss_gb, 0.36);
  assert.equal(c.nodes.amaru.cpu_cores, 0.017);
  assert.equal(c.nodes.amaru.ledger, null);
  assert.deepEqual(c.nodes.amaru.spec, spec(24, 2, 4, 80));
});

test('card figures: missing data gives nulls, not errors', () => {
  const c = cardFigures({ nodes: { classic: { ...summary.nodes.classic, stats: null } } }, null);
  assert.equal(c.nodes.classic.rss_gb, null);
  assert.equal(c.nodes.classic.cpu_cores, null);
  assert.equal(c.nodes.classic.within1_pct, null);
  assert.equal(c.nodes.amaru.spec, null);
  assert.equal(c.nodes.amaru.name, 'amaru');
});

test('formatting', () => {
  assert.equal(fmtGb(0.364), '0.36 GB');
  assert.equal(fmtGb(13.75), '13.8 GB');
  assert.equal(fmtCores(0.0172), '0.017 cores');
  assert.equal(fmtCores(0.168), '0.17 cores');
  assert.equal(fmtPct(99.25), '99.3%');
  assert.equal(fmtGb(null), 'No data');
});

test('card text: figures shown, house rules kept', () => {
  const live = strings(buildCard(cardFigures(summary, series), '2026-12-14', 'live'));
  const all = live.join(' | ');
  for (const s of ['US$24', 'US$96', '13.7 GB', '0.36 GB', '99.3%', '98.9%', 'LAST 7 DAYS TO 14 DEC 2026', 'compare.cardanode.com.au', '2 CPU · 4 GB RAM · 80 GB disk', '6 CPU · 16 GB RAM · 320 GB disk']) {
    assert.ok(all.includes(s), 'missing ' + s);
  }
  const fallback = strings(buildCard(DEFAULT_CARD, '', 'default')).join(' | ');
  for (const t of [all, fallback]) {
    assert.ok(!/[–—]/.test(t), 'no en or em dashes');
    assert.ok(!/\b(faster|slower|better|worse|wins?|beats?)\b/i.test(t), 'no verdicts');
    assert.ok(!/\b(sydney|frankfurt|europe|gold coast|australia|germany)\b/i.test(t), 'no locations');
    assert.ok(!/\b\d{1,3}(\.\d{1,3}){3}\b/.test(t), 'no IP addresses');
    assert.ok(!/median delay|p95|95th/i.test(t), 'no Amaru only delay figures');
  }
  assert.ok(!fallback.includes('No data'));
});

test('ledger line shows only when set', () => {
  const c = cardFigures(summary, series);
  assert.ok(!strings(buildCard(c, '2026-12-14')).includes('LEDGER'));
  c.nodes.classic.ledger = 'in memory';
  const s = strings(buildCard(c, '2026-12-14'));
  assert.equal(s.filter((x) => x === 'LEDGER').length, 1);
  assert.ok(s.includes('in memory'));
});
