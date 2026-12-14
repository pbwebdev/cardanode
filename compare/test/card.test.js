import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFigures, cardMaxAge, ledgerAt, usageFrom } from '../src/lib/card.js';
import { buildCard, DEFAULT_CARD, fmtGb, fmtCores, fmtPct, fmtSince } from '../src/lib/og-template.js';
import { LEDGER } from '../src/lib/config.js';
import { NOTES } from '../src/notes-data.js';

const sec = (iso) => Date.parse(iso) / 1000;
const spec = (price, cpu, ram, disk) => ({ price_usd_month: price, cpu, ram_gb: ram, disk_gb: disk });
const H = 3600;
const T0 = sec('2026-12-10T00:00:00Z');

const summary = {
  from: T0, to: T0 + 13 * H,
  nodes: {
    classic: { name: 'Classic', software: 'cardano-node', version: '11.1.3', spec: spec(96, 6, 16, 320), stats: { delay: { within1_pct: 98.9 } } },
    amaru: { name: 'Amaru', software: 'Amaru', version: '10.11.20261210', spec: spec(24, 2, 4, 80), stats: { delay: { within1_pct: 99.3 } } },
  },
};

const hours = (n) => Array.from({ length: n }, (_, i) => T0 + i * H);
// Classic: 2 outage hours at 0.15 GB among 7 normal hours near 13.7 GB, then 4 hours on disk near 6.2 GB.
const series = {
  nodes: {
    classic: {
      t: hours(14),
      rss_gb: [13.7, 13.75, 13.8, 0.15, 0.15, 13.7, 13.76, 13.75, 13.74, 6.1, 6.2, 6.3, 6.2, null],
      cpu: [0.04, 0.05, 0.04, 0.9, 0.9, 0.04, 0.04, 0.05, 0.04, 0.03, 0.03, 0.03, 0.03, null],
    },
    amaru: { t: hours(3), rss_gb: [0.3, 0.36, 0.4], cpu: [0.017, 0.016, 0.018] },
  },
};

// The series as it stood at time `to`: no points after it.
function upTo(to) {
  const nodes = {};
  for (const [k, v] of Object.entries(series.nodes)) {
    const keep = v.t.map((t) => t <= to);
    nodes[k] = Object.fromEntries(Object.entries(v).map(([f, arr]) => [f, arr.filter((_, i) => keep[i])]));
  }
  return { nodes };
}

const NO_CHANGE = { classic: [{ from: null, value: 'in memory' }], amaru: [{ from: null, value: 'on disk' }] };
const iso = (s) => new Date(s * 1000).toISOString().replace('.000Z', 'Z');
// Switch stopped the node at 8:20, back at the tip 8:40, so usage counts from 9:00.
const SWITCH = {
  classic: [{ from: null, value: 'in memory' }, { from: iso(T0 + 8 * H + 1200), settled: iso(T0 + 8 * H + 2400), value: 'on disk (LSM)' }],
  amaru: [{ from: null, value: 'on disk' }],
};

function strings(node, out = []) {
  if (typeof node === 'string') out.push(node);
  else if (Array.isArray(node)) node.forEach((n) => strings(n, out));
  else if (node && node.props) strings(node.props.children, out);
  return out;
}

test('card figures: hourly medians shrug off a few outage hours', () => {
  const c = cardFigures({ ...summary, to: T0 + 8 * H }, upTo(T0 + 8 * H), NO_CHANGE);
  assert.equal(c.nodes.classic.rss_gb, 13.74);
  assert.equal(c.nodes.classic.cpu_cores, 0.04);
  assert.equal(c.nodes.classic.hours, 9);
  assert.equal(c.nodes.classic.usage_from, null);
  assert.equal(c.nodes.classic.within1_pct, 98.9);
  assert.equal(c.nodes.classic.ledger, 'in memory');
  assert.equal(c.nodes.amaru.rss_gb, 0.36);
  assert.equal(c.nodes.amaru.cpu_cores, 0.017);
  assert.equal(c.nodes.amaru.ledger, 'on disk');
  assert.deepEqual(c.nodes.amaru.spec, spec(24, 2, 4, 80));
});

test('card figures: after a ledger change, usage counts from the first full hour after it settled', () => {
  const c = cardFigures(summary, series, SWITCH);
  assert.equal(c.nodes.classic.ledger, 'on disk (LSM)');
  assert.equal(c.nodes.classic.usage_from, T0 + 9 * H);
  assert.equal(c.nodes.classic.hours, 4);
  assert.equal(c.nodes.classic.rss_gb, 6.2);
  assert.equal(c.nodes.classic.cpu_cores, 0.03);
  assert.equal(c.nodes.amaru.usage_from, null);
  assert.equal(c.nodes.amaru.hours, 3);
});

test('ledger history: before, during and long after a change', () => {
  const h = SWITCH.classic;
  assert.equal(ledgerAt(h, T0 + 8 * H).value, 'in memory');
  assert.equal(ledgerAt(h, T0 + 8 * H + 1200).value, 'on disk (LSM)');
  // before the switch: whole range
  assert.equal(usageFrom(h, T0, T0 + 8 * H), null);
  // switched but not settled yet: the window starts in the future, so no figures yet
  assert.equal(usageFrom(h, T0, T0 + 8 * H + 1800), T0 + 9 * H);
  const during = cardFigures({ ...summary, to: T0 + 8 * H + 1800 }, upTo(T0 + 8 * H + 1800), SWITCH);
  assert.equal(during.nodes.classic.rss_gb, null);
  // more than 7 days later the switch is before the range start: whole range again
  assert.equal(usageFrom(h, T0 + 10 * 86400, T0 + 17 * 86400), null);
});

test('formatting', () => {
  assert.equal(fmtGb(0.364), '0.36 GB');
  assert.equal(fmtGb(13.75), '13.8 GB');
  assert.equal(fmtCores(0.0172), '0.017 cores');
  assert.equal(fmtCores(0.168), '0.17 cores');
  assert.equal(fmtPct(99.25), '99.3%');
  assert.equal(fmtGb(null), 'No data');
  assert.equal(fmtSince(sec('2026-12-14T07:00:00Z')), 'since 14 Dec, 5 pm AEST');
  assert.equal(fmtSince(sec('2026-12-14T14:00:00Z')), 'since 15 Dec, 12 am AEST');
  assert.equal(fmtSince(sec('2026-12-14T02:30:00Z')), 'since 14 Dec, 12:30 pm AEST');
});

test('card text: figures shown, windows named, house rules kept', () => {
  const live = strings(buildCard(cardFigures(summary, series, SWITCH), '2026-12-14', 'live'));
  const all = live.join(' | ');
  for (const s of ['US$24', 'US$96', '6.2 GB', '0.36 GB', '99.3%', '98.9%', 'LAST 7 DAYS TO 14 DEC 2026', 'compare.cardanode.com.au',
    '2 CPU · 4 GB RAM · 80 GB disk', '6 CPU · 16 GB RAM · 320 GB disk', 'LEDGER', 'on disk (LSM)', 'on disk', 'since 10 Dec, 7 pm AEST', 'last 7 days']) {
    assert.ok(all.includes(s), 'missing ' + s);
  }
  // the since line sits under Classic's RAM and CPU only
  assert.equal(live.filter((x) => x === 'since 10 Dec, 7 pm AEST').length, 2);
  const plain = strings(buildCard(cardFigures(summary, series, NO_CHANGE), '2026-12-14', 'live'));
  assert.ok(!plain.some((x) => x.startsWith('since ')));
  assert.ok(!plain.includes('last 7 days'));
  const fallback = strings(buildCard(DEFAULT_CARD, '', 'default')).join(' | ');
  // Server details on the card are price, CPU, RAM and disk only.
  for (const n of Object.values(cardFigures(summary, series, SWITCH).nodes)) {
    assert.deepEqual(Object.keys(n.spec).sort(), ['cpu', 'disk_gb', 'price_usd_month', 'ram_gb']);
  }
  for (const t of [all, fallback]) {
    assert.ok(!/[–—]/.test(t), 'no en or em dashes');
    assert.ok(!/\b(faster|slower|better|worse|wins?|beats?)\b/i.test(t), 'no verdicts');
    assert.ok(!/\bswap\b/i.test(t), 'no mention of swap');
    assert.ok(!/\b\d{1,3}(\.\d{1,3}){3}\b/.test(t), 'no IP addresses');
    assert.ok(!/median delay|p95|95th/i.test(t), 'no Amaru only delay figures');
  }
  assert.ok(!fallback.includes('No data'));
});

test('ledger changes and their notes use the same times', () => {
  for (const [node, history] of Object.entries(LEDGER)) {
    for (const e of history.filter((x) => x.from)) {
      const note = NOTES.find((n) => n.start === e.from);
      assert.ok(note, `no note starts at ${node} ledger change ${e.from}`);
      assert.equal(note.end, e.settled, 'note ends when the node settled');
      assert.ok((note.events || []).some((l) => l.node === node && l.from === e.from), 'note labels the restart');
    }
  }
});

test('card cache time: short while figures are missing or building', () => {
  assert.equal(cardMaxAge(cardFigures(summary, series, NO_CHANGE)), 86400);
  // 4 hours since the switch
  assert.equal(cardMaxAge(cardFigures(summary, series, SWITCH)), 3600);
  // switched, no readings since yet
  assert.equal(cardMaxAge(cardFigures({ ...summary, to: T0 + 8 * H + 1800 }, upTo(T0 + 8 * H + 1800), SWITCH)), 600);
  assert.equal(cardMaxAge(null), 600);
});

test('the shipped LSM switch: Classic on disk (LSM) from 8 am AEST 14 Dec, Amaru on disk', () => {
  const at = sec('2026-12-14T03:00:00Z');
  assert.equal(ledgerAt(LEDGER.classic, sec('2026-12-13T21:00:00Z')).value, 'in memory');
  assert.equal(ledgerAt(LEDGER.classic, at).value, 'on disk (LSM)');
  assert.equal(ledgerAt(LEDGER.amaru, at).value, 'on disk');
  assert.equal(fmtSince(usageFrom(LEDGER.classic, at - 7 * 86400, at)), 'since 14 Dec, 8 am AEST');
  assert.equal(usageFrom(LEDGER.classic, sec('2026-12-21T23:00:00Z') - 7 * 86400, sec('2026-12-21T23:00:00Z')), null);
});
