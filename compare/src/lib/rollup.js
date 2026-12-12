// Hourly rollup maths. Pure: takes counted samples, returns hourly rows.
import { MIN_INTERVAL_S } from './config.js';
import { median } from './stats.js';

export const HOURLY_COLUMNS = [
  'hour', 'n', 'n_up',
  'cpu_sum', 'cpu_n', 'rss_sum', 'rss_n', 'mem_sum', 'mem_n',
  'rx_sum', 'tx_sum', 'net_secs',
  'conns_sum', 'conns_n', 'lag_sum', 'lag_n', 'lag_max',
  'disk_last', 'disk_ts', 'blocks_sum',
  'lat_w', 'cdf1_wsum', 'cdf3_wsum', 'cdf5_wsum',
  'p50_med', 'p95_med', 'lat_max',
  'last_sum', 'last_n', 'catchup_sum',
];

const nn = (v) => v !== null && v !== undefined;

// A sample counts in rollups and charts unless it was a manual run.
export function isCounted(sample) {
  return !nn(sample.interval_s) || sample.interval_s >= MIN_INTERVAL_S;
}

// Whether a sample's block delay figures count. Catch-up after a start is left
// out: the first 15 minutes after the node started (the sample window overlaps
// them), any Amaru catch-up block, and a node more than 3 minutes behind the
// chain. Every other metric of the sample still counts.
export const DELAY_WARMUP_S = 900;
export const DELAY_MAX_LAG_S = 180;
export function delayCounted(s) {
  if (!nn(s.uptime_s)) return false;
  const iv = nn(s.interval_s) ? s.interval_s : 300;
  if (s.uptime_s - iv < DELAY_WARMUP_S) return false;
  if (nn(s.catchup_blocks) && s.catchup_blocks > 0) return false;
  if (nn(s.tip_lag_s) && s.tip_lag_s > DELAY_MAX_LAG_S) return false;
  return true;
}

export function hourOf(ts) {
  return Math.floor(ts / 3600) * 3600;
}

// Hour window touched by a batch: [start, end) in unix seconds.
export function hourWindow(minTs, maxTs) {
  return { start: hourOf(minTs), end: hourOf(maxTs) + 3600 };
}

function emptyRow(hour) {
  const row = {};
  for (const c of HOURLY_COLUMNS) row[c] = null;
  row.hour = hour;
  row.n = 0;
  row.n_up = 0;
  row.cpu_sum = 0; row.cpu_n = 0;
  row.rss_sum = 0; row.rss_n = 0;
  row.mem_sum = 0; row.mem_n = 0;
  row.rx_sum = 0; row.tx_sum = 0; row.net_secs = 0;
  row.conns_sum = 0; row.conns_n = 0;
  row.lag_sum = 0; row.lag_n = 0;
  row.blocks_sum = 0;
  row.lat_w = 0; row.cdf1_wsum = 0; row.cdf3_wsum = 0; row.cdf5_wsum = 0;
  row.last_sum = 0; row.last_n = 0; row.catchup_sum = 0;
  return row;
}

// samples: counted samples of one label, any order. Returns hourly rows by hour.
export function computeHourly(label, samples) {
  const byHour = new Map();
  for (const s of samples) {
    if (!isCounted(s)) continue;
    const h = hourOf(s.ts);
    if (!byHour.has(h)) byHour.set(h, []);
    byHour.get(h).push(s);
  }
  const rows = [];
  for (const [hour, list] of byHour) {
    list.sort((a, b) => a.ts - b.ts);
    const row = emptyRow(hour);
    const p50s = [];
    const p95s = [];
    for (const s of list) {
      row.n++;
      if (s.node_up === 1) row.n_up++;
      if (nn(s.cpu_cores)) { row.cpu_sum += s.cpu_cores; row.cpu_n++; }
      if (nn(s.rss_mb)) { row.rss_sum += s.rss_mb; row.rss_n++; }
      if (nn(s.mem_used_pct)) { row.mem_sum += s.mem_used_pct; row.mem_n++; }
      if (nn(s.conns)) { row.conns_sum += s.conns; row.conns_n++; }
      if (nn(s.tip_lag_s)) {
        row.lag_sum += s.tip_lag_s; row.lag_n++;
        row.lag_max = row.lag_max === null ? s.tip_lag_s : Math.max(row.lag_max, s.tip_lag_s);
      }
      if (nn(s.net_rx_bytes) && nn(s.net_tx_bytes) && nn(s.interval_s)) {
        row.rx_sum += s.net_rx_bytes; row.tx_sum += s.net_tx_bytes; row.net_secs += s.interval_s;
      }
      if (nn(s.disk_used_gb)) { row.disk_last = s.disk_used_gb; row.disk_ts = s.ts; }
      if (nn(s.blocks)) row.blocks_sum += s.blocks;

      if (label === 'amaru' && nn(s.catchup_blocks)) row.catchup_sum += s.catchup_blocks;
      if (!delayCounted(s)) continue;
      const hasCdf = nn(s.cdf1) && nn(s.cdf3) && nn(s.cdf5);
      if (label === 'amaru') {
        const w = nn(s.lat_samples) ? s.lat_samples : 0;
        if (w > 0 && hasCdf) {
          row.lat_w += w;
          row.cdf1_wsum += s.cdf1 * w;
          row.cdf3_wsum += s.cdf3 * w;
          row.cdf5_wsum += s.cdf5 * w;
        }
        if (nn(s.lat_p50_ms)) p50s.push(s.lat_p50_ms);
        if (nn(s.lat_p95_ms)) p95s.push(s.lat_p95_ms);
        if (nn(s.lat_max_ms)) row.lat_max = row.lat_max === null ? s.lat_max_ms : Math.max(row.lat_max, s.lat_max_ms);
      } else {
        if (hasCdf) {
          row.lat_w += 1;
          row.cdf1_wsum += s.cdf1;
          row.cdf3_wsum += s.cdf3;
          row.cdf5_wsum += s.cdf5;
        }
        if (nn(s.lat_last_ms)) { row.last_sum += s.lat_last_ms; row.last_n++; }
      }
    }
    row.p50_med = median(p50s);
    row.p95_med = median(p95s);
    rows.push(row);
  }
  rows.sort((a, b) => a.hour - b.hour);
  return rows;
}
