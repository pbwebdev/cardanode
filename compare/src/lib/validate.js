// Pure validation and normalisation of one logger sample. No Workers globals.
import { DELAY_SOURCE, MIN_TS, TS_FUTURE_SLACK_S } from './config.js';

// [column, min, max, integer?]. Columns we never store (cores, disk_total_gb,
// cpu_pct_machine) are simply absent here, so they are dropped.
const NUMERIC = [
  ['interval_s', 0, 1e9, true],
  ['restarts', 0, 1e7, true],
  ['uptime_s', 0, 1e10, true],
  ['cpu_cores', 0, 512, false],
  ['rss_mb', 0, 1e7, false],
  ['mem_used_pct', 0, 100, false],
  ['load1', 0, 10000, false],
  ['net_rx_bytes', 0, 1e13, true],
  ['net_tx_bytes', 0, 1e13, true],
  ['conns', 0, 1e6, true],
  ['disk_used_gb', 0, 1e6, false],
  ['tip_slot', 0, 1e10, true],
  ['block_height', 0, 1e10, true],
  ['tip_lag_s', -600, 1e9, true],
  ['blocks', 0, 1e6, true],
  ['lat_p50_ms', 0, 3.6e6, false],
  ['lat_p95_ms', 0, 3.6e6, false],
  ['lat_max_ms', 0, 3.6e6, false],
  ['lat_last_ms', 0, 3.6e6, false],
  ['lat_samples', 0, 1e9, true],
  ['cdf1', 0, 1, false],
  ['cdf3', 0, 1, false],
  ['cdf5', 0, 1, false],
  ['catchup_blocks', 0, 1e9, true],
  ['warn', 0, 1e9, true],
  ['err', 0, 1e9, true],
];

const VERSION_RE = /^[0-9][0-9A-Za-z.+_-]{0,39}$/;
const COLLECTOR_RE = /^[0-9][0-9.]{0,15}$/;

// Stored columns in a fixed order (label and received_at are bound separately).
export const SAMPLE_COLUMNS = [
  'ts', 'interval_s', 'node_up', 'restarts', 'uptime_s', 'version',
  'cpu_cores', 'rss_mb', 'mem_used_pct', 'load1',
  'net_rx_bytes', 'net_tx_bytes', 'conns', 'disk_used_gb',
  'tip_slot', 'block_height', 'tip_lag_s', 'blocks',
  'delay_source', 'lat_p50_ms', 'lat_p95_ms', 'lat_max_ms', 'lat_last_ms',
  'lat_samples', 'cdf1', 'cdf3', 'cdf5', 'catchup_blocks',
  'warn', 'err', 'collector',
];

function cleanNumber(v, min, max, integer) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (v < min || v > max) return null;
  return integer ? Math.round(v) : v;
}

// Returns the normalised sample, or null when the sample must be skipped.
export function validateSample(raw, label, nowS) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const ts = raw.ts;
  if (typeof ts !== 'number' || !Number.isInteger(ts)) return null;
  if (ts < MIN_TS || ts > nowS + TS_FUTURE_SLACK_S) return null;

  const out = { ts };
  for (const [col, min, max, integer] of NUMERIC) out[col] = cleanNumber(raw[col], min, max, integer);
  out.node_up = raw.node_up === true ? 1 : raw.node_up === false ? 0 : null;
  out.version = typeof raw.version === 'string' && VERSION_RE.test(raw.version) ? raw.version : null;
  out.collector = typeof raw.collector === 'string' && COLLECTOR_RE.test(raw.collector) ? raw.collector : null;
  out.delay_source = DELAY_SOURCE[label] || null;
  return out;
}

// True when any sample names a label other than the token's label.
export function hasLabelMismatch(samples, label) {
  for (const s of samples) {
    if (s && typeof s === 'object' && s.label !== undefined && s.label !== null && s.label !== label) return true;
  }
  return false;
}

// Validates a whole batch. Returns { valid, skipped }.
export function validateBatch(samples, label, nowS) {
  const valid = [];
  let skipped = 0;
  for (const raw of samples) {
    const s = validateSample(raw, label, nowS);
    if (s) valid.push(s); else skipped++;
  }
  return { valid, skipped };
}
