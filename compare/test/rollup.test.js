import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHourly, hourWindow, isCounted, delayCounted } from '../src/lib/rollup.js';
import { validateSample } from '../src/lib/validate.js';
import { amaru, classic, T0 } from './helpers/make.js';

const NOW = T0 + 1e6;
const v = (label, s) => validateSample(s, label, NOW);

test('hour window covers touched hours', () => {
  assert.deepEqual(hourWindow(T0 + 10, T0 + 3700), { start: T0, end: T0 + 7200 });
  assert.deepEqual(hourWindow(T0, T0), { start: T0, end: T0 + 3600 });
});

test('interval_s under 60 is excluded, null is counted', () => {
  assert.equal(isCounted({ interval_s: 59 }), false);
  assert.equal(isCounted({ interval_s: 60 }), true);
  assert.equal(isCounted({ interval_s: null }), true);
  const rows = computeHourly('amaru', [
    v('amaru', amaru(T0 + 10, { interval_s: null })),
    v('amaru', amaru(T0 + 20, { interval_s: 10 })),
    v('amaru', amaru(T0 + 320, { interval_s: 300 })),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].n, 2);
});

test('amaru hourly maths: weighted cdf, medians, sums', () => {
  const rows = computeHourly('amaru', [
    v('amaru', amaru(T0 + 100, { lat_samples: 10, cdf1: 1.0, cdf3: 1.0, cdf5: 1.0, lat_p50_ms: 100, lat_p95_ms: 200, lat_max_ms: 300, blocks: 10, node_up: true })),
    v('amaru', amaru(T0 + 400, { lat_samples: 30, cdf1: 0.5, cdf3: 0.9, cdf5: 1.0, lat_p50_ms: 300, lat_p95_ms: 500, lat_max_ms: 900, blocks: 30, node_up: false, cpu_cores: 0.03, disk_used_gb: 14.2 })),
    v('amaru', amaru(T0 + 700, { lat_samples: 0, cdf1: 0.1, lat_p50_ms: 200, lat_p95_ms: 400, lat_max_ms: 100, blocks: 0 })),
  ]);
  const r = rows[0];
  assert.equal(r.n, 3);
  assert.equal(r.n_up, 2);
  assert.equal(r.lat_w, 40);
  assert.equal(r.cdf1_wsum, 10 * 1.0 + 30 * 0.5); // 25
  assert.ok(Math.abs(r.cdf3_wsum - (10 + 27)) < 1e-9);
  assert.equal(r.p50_med, 200);
  assert.equal(r.p95_med, 400);
  assert.equal(r.lat_max, 900);
  assert.equal(r.blocks_sum, 40);
  assert.ok(Math.abs(r.cpu_sum - (0.01 + 0.03 + 0.01)) < 1e-9);
  assert.equal(r.cpu_n, 3);
  assert.equal(r.disk_last, 22.2); // latest sample with a disk value is the third one
  assert.equal(r.disk_ts, T0 + 700);
  assert.equal(r.rx_sum, 900000);
  assert.equal(r.net_secs, 900);
});

test('net sums need rx, tx and interval together', () => {
  const rows = computeHourly('amaru', [
    v('amaru', amaru(T0 + 100, { net_rx_bytes: 1000, net_tx_bytes: 500, interval_s: 300 })),
    v('amaru', amaru(T0 + 400, { net_rx_bytes: 5000, net_tx_bytes: null })),
    v('amaru', amaru(T0 + 700, { net_rx_bytes: 7000, net_tx_bytes: 7000, interval_s: null })),
  ]);
  assert.equal(rows[0].rx_sum, 1000);
  assert.equal(rows[0].net_secs, 300);
});

test('classic uses weight 1 per sample and averages lat_last_ms', () => {
  const rows = computeHourly('classic', [
    v('classic', classic(T0 + 100, { cdf1: 0.9, cdf3: 1.0, cdf5: 1.0, lat_last_ms: 1000 })),
    v('classic', classic(T0 + 400, { cdf1: 0.7, cdf3: 0.9, cdf5: 1.0, lat_last_ms: 500 })),
    v('classic', classic(T0 + 700, { cdf1: null, cdf3: null, cdf5: null, lat_last_ms: 300 })),
  ]);
  const r = rows[0];
  assert.equal(r.lat_w, 2);
  assert.ok(Math.abs(r.cdf1_wsum - 1.6) < 1e-9);
  assert.equal(r.last_sum, 1800);
  assert.equal(r.last_n, 3);
  assert.equal(r.p50_med, null);
});

test('hours split correctly and sort', () => {
  const rows = computeHourly('amaru', [v('amaru', amaru(T0 + 3700)), v('amaru', amaru(T0 + 10))]);
  assert.deepEqual(rows.map((r) => r.hour), [T0, T0 + 3600]);
});

test('delayCounted: each condition and its boundary', () => {
  const ok = { uptime_s: 100000, interval_s: 300, catchup_blocks: 0, tip_lag_s: 30 };
  assert.equal(delayCounted(ok), true);
  // unknown uptime
  assert.equal(delayCounted({ ...ok, uptime_s: null }), false);
  // window overlaps the first 15 minutes: uptime - interval < 900
  assert.equal(delayCounted({ ...ok, uptime_s: 1199 }), false);
  assert.equal(delayCounted({ ...ok, uptime_s: 1200 }), true);
  assert.equal(delayCounted({ ...ok, uptime_s: 899, interval_s: 0 }), false);
  assert.equal(delayCounted({ ...ok, uptime_s: 900, interval_s: 0 }), true);
  // null interval counts as 300
  assert.equal(delayCounted({ ...ok, uptime_s: 1199, interval_s: null }), false);
  assert.equal(delayCounted({ ...ok, uptime_s: 1200, interval_s: null }), true);
  // catch-up blocks
  assert.equal(delayCounted({ ...ok, catchup_blocks: 1 }), false);
  assert.equal(delayCounted({ ...ok, catchup_blocks: null }), true);
  // tip lag over 3 minutes
  assert.equal(delayCounted({ ...ok, tip_lag_s: 180 }), true);
  assert.equal(delayCounted({ ...ok, tip_lag_s: 181 }), false);
  assert.equal(delayCounted({ ...ok, tip_lag_s: null }), true);
});

test('hourly: left-out samples drop delay fields only', () => {
  const rows = computeHourly('amaru', [
    v('amaru', amaru(T0 + 100, { lat_samples: 10, lat_p50_ms: 100, lat_max_ms: 300 })),
    v('amaru', amaru(T0 + 400, { lat_samples: 10, lat_p50_ms: 9000, lat_max_ms: 99999, catchup_blocks: 4, cpu_cores: 0.5 })),
    v('amaru', amaru(T0 + 700, { lat_samples: 10, lat_p50_ms: 9000, lat_max_ms: 99999, tip_lag_s: 500 })),
    v('amaru', amaru(T0 + 1000, { lat_samples: 10, lat_p50_ms: 9000, lat_max_ms: 99999, uptime_s: 600 })),
  ]);
  const r = rows[0];
  assert.equal(r.n, 4);
  assert.equal(r.lat_w, 10);
  assert.equal(r.p50_med, 100);
  assert.equal(r.lat_max, 300);
  assert.equal(r.catchup_sum, 4);
  assert.equal(r.cpu_n, 4);
  assert.equal(r.lag_n, 4);
});

test('hourly: classic delay also skips catch-up', () => {
  const rows = computeHourly('classic', [
    v('classic', classic(T0 + 100, { lat_last_ms: 500 })),
    v('classic', classic(T0 + 400, { lat_last_ms: 9000, tip_lag_s: 300 })),
  ]);
  assert.equal(rows[0].lat_w, 1);
  assert.equal(rows[0].last_n, 1);
  assert.equal(rows[0].last_sum, 500);
});
