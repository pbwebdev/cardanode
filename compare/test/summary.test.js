import test from 'node:test';
import assert from 'node:assert/strict';
import { nodeStats, buildSummary, buildSeries, chooseBucketHours, hourlySeries, rawSeries, mergeRows, nodeStatus } from '../src/lib/summary.js';
import { computeHourly } from '../src/lib/rollup.js';
import { validateSample } from '../src/lib/validate.js';
import { median, round } from '../src/lib/stats.js';
import { amaru, classic, T0 } from './helpers/make.js';

const NOW = T0 + 1e6;
const v = (label, s) => validateSample(s, label, NOW);

test('median and round helpers', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
  assert.equal(median([null, 5]), 5);
  assert.equal(round(0.00849, 3), 0.008);
  assert.equal(round(13.55, 1), 13.6);
  assert.equal(round(null, 1), null);
});

test('bucket sizing keeps buckets at or under 360', () => {
  assert.equal(chooseBucketHours(168), 1);
  assert.equal(chooseBucketHours(360), 1);
  assert.equal(chooseBucketHours(361), 2);
  assert.equal(chooseBucketHours(720), 2);
  assert.equal(chooseBucketHours(721), 3);
  assert.equal(chooseBucketHours(1440), 4);
  assert.equal(chooseBucketHours(2160), 6);
  assert.equal(chooseBucketHours(2880), 8);
  assert.equal(chooseBucketHours(4320), 12);
  assert.equal(chooseBucketHours(8640), 24);
  assert.equal(chooseBucketHours(100000), 24);
});

function amaruRows() {
  const s = [
    v('amaru', amaru(T0 + 100, { lat_samples: 10, cdf1: 1.0, cdf3: 1.0, cdf5: 1.0, lat_p50_ms: 100, lat_p95_ms: 200, lat_max_ms: 300, blocks: 10, uptime_s: 5000 })),
    v('amaru', amaru(T0 + 400, { lat_samples: 30, cdf1: 0.5, cdf3: 0.9, cdf5: 1.0, lat_p50_ms: 300, lat_p95_ms: 500, lat_max_ms: 900, blocks: 30, node_up: false })),
    v('amaru', amaru(T0 + 3700, { lat_samples: 20, cdf1: 1.0, cdf3: 1.0, cdf5: 1.0, lat_p50_ms: 500, lat_p95_ms: 700, lat_max_ms: 400, blocks: 20, rss_mb: 256, disk_used_gb: 14 })),
  ];
  return computeHourly('amaru', s);
}

test('amaru stats by hand', () => {
  const st = nodeStats('amaru', amaruRows(), 1, 0);
  assert.equal(st.checks, 3);
  assert.equal(st.uptime_pct, 66.7);
  assert.equal(st.restarts, 1);
  // hour 1: p50 median(100,300)=200; hour 2: 500. median of [200,500] = 350
  assert.equal(st.delay.p50_ms, 350);
  // p95: hour1 median(200,500)=350, hour2 700, median = 525
  assert.equal(st.delay.p95_ms, 525);
  assert.equal(st.delay.max_ms, 900);
  // within1 = (10*1 + 30*.5 + 20*1) / 60 = 45/60 = 75
  assert.equal(st.delay.within1_pct, 75);
  // within3 = (10 + 27 + 20)/60 = 95
  assert.equal(st.delay.within3_pct, 95);
  assert.equal(st.delay.within5_pct, 100);
  assert.equal(st.delay.blocks_measured, 60);
  assert.equal(st.delay.sampled_ms, null);
  assert.equal(st.delay.source, 'amaru-adopt');
  assert.equal(st.cpu_cores, 0.01);
  // rss mean (111+111+256)/3 = 159.333 MB => 0.15560 GB (2 dp)
  assert.equal(st.rss_gb, 0.16);
  assert.equal(st.disk_used_gb, 14);
  // net: 900000 rx over 900 s => 1000 B/s => 86.4 MB/day => 0.09 GB (2 dp)
  assert.equal(st.net_in_gb_day, 0.09);
  assert.equal(st.net_out_gb_day, 0.02);
  assert.equal(st.tip_lag_s, 30);
  assert.equal(st.conns, 22);
});

test('classic stats: no percentiles, sampled_ms is the mean of lat_last_ms', () => {
  const rows = computeHourly('classic', [
    v('classic', classic(T0 + 100, { lat_last_ms: 1000 })),
    v('classic', classic(T0 + 400, { lat_last_ms: 500 })),
  ]);
  const st = nodeStats('classic', rows, 0, 0);
  assert.equal(st.delay.p50_ms, null);
  assert.equal(st.delay.p95_ms, null);
  assert.equal(st.delay.max_ms, null);
  assert.equal(st.delay.blocks_measured, null);
  assert.equal(st.delay.sampled_ms, 750);
  assert.equal(st.delay.within1_pct, 90);
  assert.equal(st.delay.source, 'cardano-node-fetch-cdf');
  assert.equal(st.rss_gb, 12);
});

test('stats are null with no counted samples', () => {
  assert.equal(nodeStats('amaru', [], 0, 0), null);
});

test('status: waiting, live, stale', () => {
  assert.equal(nodeStatus({ first_ts: null }, NOW), 'waiting');
  assert.equal(nodeStatus(undefined, NOW), 'waiting');
  assert.equal(nodeStatus({ first_ts: 1, last_ts: NOW - 1200 }, NOW), 'live');
  assert.equal(nodeStatus({ first_ts: 1, last_ts: NOW - 1201 }, NOW), 'stale');
});

test('summary: Classic waiting, Amaru live', () => {
  const rows = amaruRows();
  const s = buildSummary({
    range: '7d', from: T0 - 86400, nowS: T0 + 3800,
    meta: { amaru: { first_ts: T0 + 100, last_ts: T0 + 3700, version: '0.0.1' }, classic: { first_ts: null, last_ts: null, version: null } },
    hourlyByLabel: { amaru: rows },
    eventsByLabel: { amaru: [{ kind: 'restart' }, { kind: 'upgrade' }, { kind: 'upgrade' }] },
  });
  assert.deepEqual(Object.keys(s.nodes), ['classic', 'amaru']);
  assert.equal(s.nodes.classic.status, 'waiting');
  assert.equal(s.nodes.classic.stats, null);
  assert.equal(s.nodes.classic.version, null);
  assert.deepEqual(s.nodes.classic.spec, { price_usd_month: 96, cpu: 6, ram_gb: 16, disk_gb: 320 });
  assert.equal(s.nodes.amaru.status, 'live');
  assert.equal(s.nodes.amaru.stats.restarts, 1);
  assert.equal(s.nodes.amaru.stats.upgrades, 2);
  assert.equal(s.first_ts, T0 + 100);
  assert.equal(s.last_ts, T0 + 3700);
  assert.deepEqual(s.nodes.amaru.spec, { price_usd_month: 24, cpu: 2, ram_gb: 4, disk_gb: 80 });
});

test('7d series: one point per hourly row, values by hand', () => {
  const ser = hourlySeries('amaru', amaruRows(), 1);
  assert.deepEqual(ser.t, [T0, T0 + 3600]);
  assert.deepEqual(ser.delay_ms, [200, 500]);
  assert.deepEqual(ser.delay_p95_ms, [350, 700]);
  assert.deepEqual(ser.within1, [62.5, 100]); // (10+15)/40, 20/20
  assert.deepEqual(ser.up_pct, [50, 100]);
  // net: 600000 rx over 600 s = 1000 B/s => 3.6 MB per hour
  assert.deepEqual(ser.net_in_mb_h, [3.6, 3.6]);
  assert.deepEqual(ser.rss_gb, [0.108, 0.25]);
  const lens = Object.values(ser).map((a) => a.length);
  assert.ok(lens.every((n) => n === 2));
});

test('merged buckets: sums add, delay is median of hourly medians', () => {
  const rows = amaruRows(); // hours T0 and T0+3600
  const ser = hourlySeries('amaru', rows, 2);
  assert.equal(ser.t.length, 1);
  assert.equal(ser.t[0] % 7200, 0);
  assert.equal(ser.delay_ms[0], 350);
  assert.equal(ser.up_pct[0], 66.7);
  const m = mergeRows(rows);
  assert.equal(m.n, 3);
  assert.equal(m.disk_last, 14);
});

test('24h series from raw samples', () => {
  const ser = rawSeries('classic', [
    v('classic', classic(T0 + 100, { lat_last_ms: 800, cdf1: 0.95, net_rx_bytes: 300000, node_up: false })),
    v('classic', classic(T0 + 400, { interval_s: null })),
  ]);
  assert.deepEqual(ser.t, [T0 + 100, T0 + 400]);
  assert.deepEqual(ser.delay_ms, [800, 1000]);
  assert.deepEqual(ser.delay_p95_ms, [null, null]);
  assert.deepEqual(ser.within1, [95, 90]);
  assert.equal(ser.net_in_mb_h[0], 3.6);
  assert.equal(ser.net_in_mb_h[1], null);
  assert.deepEqual(ser.up_pct, [0, 100]);
  assert.deepEqual(ser.rss_gb, [12, 12]);
});

test('series step and shape per range', () => {
  const base = { from: T0, nowS: T0 + 86400, hourlyByLabel: {}, rawByLabel: {}, events: [{ label: 'amaru', ts: 5, kind: 'restart', version: null, extra: 1 }] };
  assert.equal(buildSeries({ ...base, range: '24h' }).step, 300);
  assert.equal(buildSeries({ ...base, range: '7d' }).step, 3600);
  assert.equal(buildSeries({ ...base, range: '30d', from: T0 - 30 * 86400 + 86400, nowS: T0 + 86400 }).step, 7200);
  assert.equal(buildSeries({ ...base, range: 'all', from: T0 - 90 * 86400, nowS: T0 }).step, 6 * 3600);
  const s = buildSeries({ ...base, range: '7d' });
  assert.deepEqual(s.nodes.classic.t, []);
  assert.deepEqual(Object.keys(s.nodes.amaru), ['t', 'delay_ms', 'delay_p95_ms', 'within1', 'cpu', 'rss_gb', 'mem_pct', 'net_in_mb_h', 'net_out_mb_h', 'tip_lag_s', 'conns', 'up_pct']);
  assert.deepEqual(s.events, [{ label: 'amaru', ts: 5, kind: 'restart', version: null }]);
});

test('24h series: left-out samples give null delay, other metrics stay', () => {
  const s = rawSeries('amaru', [
    v('amaru', amaru(T0 + 100, { lat_p50_ms: 150 })),
    v('amaru', amaru(T0 + 400, { lat_p50_ms: 9000, catchup_blocks: 3, cpu_cores: 0.2 })),
  ]);
  assert.deepEqual(s.delay_ms, [150, null]);
  assert.deepEqual(s.delay_p95_ms, [300, null]);
  assert.deepEqual(s.within1, [100, null]);
  assert.deepEqual(s.cpu, [0.01, 0.2]);
  assert.deepEqual(s.up_pct, [100, 100]);
});

test('blocks_measured is the delay weight, not blocks received', () => {
  const rows = computeHourly('amaru', [
    v('amaru', amaru(T0 + 100, { lat_samples: 7, blocks: 50 })),
    v('amaru', amaru(T0 + 400, { lat_samples: 5, blocks: 50, catchup_blocks: 9 })),
  ]);
  assert.equal(nodeStats('amaru', rows, 0, 0).delay.blocks_measured, 7);
  assert.equal(nodeStats('classic', computeHourly('classic', [v('classic', classic(T0 + 100))]), 0, 0).delay.blocks_measured, null);
});
