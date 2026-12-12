import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSample, validateBatch, hasLabelMismatch, SAMPLE_COLUMNS } from '../src/lib/validate.js';
import { amaru, T0 } from './helpers/make.js';

const NOW = T0 + 100000;

test('keeps good fields and drops cores, disk_total_gb, cpu_pct_machine', () => {
  const s = validateSample(amaru(T0), 'amaru', NOW);
  assert.equal(s.ts, T0);
  assert.equal(s.node_up, 1);
  assert.equal(s.cpu_cores, 0.01);
  assert.ok(!('cores' in s) && !('disk_total_gb' in s) && !('cpu_pct_machine' in s));
  assert.deepEqual(Object.keys(s).sort(), [...SAMPLE_COLUMNS].sort());
});

test('delay_source comes from the label, not the logger', () => {
  assert.equal(validateSample(amaru(T0, { delay_source: 'amaru slot_latency_ms (block adopted)' }), 'amaru', NOW).delay_source, 'amaru-adopt');
  assert.equal(validateSample(amaru(T0), 'classic', NOW).delay_source, 'cardano-node-fetch-cdf');
});

test('ts must be an integer in range', () => {
  assert.equal(validateSample(amaru(1767225599), 'amaru', NOW), null);
  assert.notEqual(validateSample(amaru(1767225600), 'amaru', NOW), null);
  assert.equal(validateSample(amaru(NOW + 601), 'amaru', NOW), null);
  assert.notEqual(validateSample(amaru(NOW + 600), 'amaru', NOW), null);
  assert.equal(validateSample(amaru(T0 + 0.5), 'amaru', NOW), null);
  assert.equal(validateSample(amaru('1797033600'), 'amaru', NOW), null);
  assert.equal(validateSample(null, 'amaru', NOW), null);
  assert.equal(validateSample([], 'amaru', NOW), null);
});

test('bad numeric fields become null, the sample stays', () => {
  const s = validateSample(amaru(T0, { cpu_cores: 513, rss_mb: -1, cdf1: 1.5, conns: NaN, mem_used_pct: '5', lat_p50_ms: Infinity, tip_lag_s: -601 }), 'amaru', NOW);
  assert.equal(s.cpu_cores, null);
  assert.equal(s.rss_mb, null);
  assert.equal(s.cdf1, null);
  assert.equal(s.conns, null);
  assert.equal(s.mem_used_pct, null);
  assert.equal(s.lat_p50_ms, null);
  assert.equal(s.tip_lag_s, null);
  assert.equal(s.cdf3, 1);
  assert.equal(validateSample(amaru(T0, { tip_lag_s: -600 }), 'amaru', NOW).tip_lag_s, -600);
});

test('node_up, version and collector rules', () => {
  assert.equal(validateSample(amaru(T0, { node_up: false }), 'amaru', NOW).node_up, 0);
  assert.equal(validateSample(amaru(T0, { node_up: 1 }), 'amaru', NOW).node_up, null);
  assert.equal(validateSample(amaru(T0, { node_up: 'true' }), 'amaru', NOW).node_up, null);
  assert.equal(validateSample(amaru(T0, { version: 'v1.2' }), 'amaru', NOW).version, null);
  assert.equal(validateSample(amaru(T0, { version: '10.5.1' }), 'amaru', NOW).version, '10.5.1');
  assert.equal(validateSample(amaru(T0, { version: '1'.repeat(41) }), 'amaru', NOW).version, null);
  assert.equal(validateSample(amaru(T0, { collector: '1.1.0' }), 'amaru', NOW).collector, '1.1.0');
  assert.equal(validateSample(amaru(T0, { collector: 'x1' }), 'amaru', NOW).collector, null);
});

test('integer columns are rounded', () => {
  assert.equal(validateSample(amaru(T0, { conns: 52.6 }), 'amaru', NOW).conns, 53);
});

test('batch counts skipped samples', () => {
  const { valid, skipped } = validateBatch([amaru(T0), { ts: 5 }, 'x', amaru(T0 + 300)], 'amaru', NOW);
  assert.equal(valid.length, 2);
  assert.equal(skipped, 2);
});

test('label mismatch detection', () => {
  assert.equal(hasLabelMismatch([amaru(T0)], 'amaru'), false);
  assert.equal(hasLabelMismatch([amaru(T0), { ts: 1 }], 'amaru'), false);
  assert.equal(hasLabelMismatch([amaru(T0), amaru(T0, { label: 'classic' })], 'amaru'), true);
  assert.equal(hasLabelMismatch([amaru(T0, { label: null })], 'amaru'), false);
});
