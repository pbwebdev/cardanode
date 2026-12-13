// Summary and series maths over hourly rows and raw samples. Pure.
import { NODES, NODE_ORDER, DELAY_SOURCE, BUCKET_HOURS, MAX_BUCKETS, LIVE_WINDOW_S } from './config.js';
import { median, round, ratio } from './stats.js';
import { delayCounted } from './rollup.js';
import { notesInRange, eventLabel } from './notes.js';

const nn = (v) => v !== null && v !== undefined;
const SUM_COLS = [
  'n', 'n_up', 'cpu_sum', 'cpu_n', 'rss_sum', 'rss_n', 'mem_sum', 'mem_n',
  'rx_sum', 'tx_sum', 'net_secs', 'conns_sum', 'conns_n', 'lag_sum', 'lag_n',
  'blocks_sum', 'lat_w', 'cdf1_wsum', 'cdf3_wsum', 'cdf5_wsum',
  'last_sum', 'last_n', 'catchup_sum',
];

// Merge hourly rows into one combined row. Sums add up, delay medians are the
// median of the hourly medians, disk is the latest reading.
export function mergeRows(rows) {
  const m = { hour: rows.length ? rows[0].hour : null, lag_max: null, lat_max: null, disk_last: null, disk_ts: null };
  for (const c of SUM_COLS) m[c] = 0;
  const p50s = [];
  const p95s = [];
  for (const r of rows) {
    for (const c of SUM_COLS) m[c] += r[c] || 0;
    if (nn(r.p50_med)) p50s.push(r.p50_med);
    if (nn(r.p95_med)) p95s.push(r.p95_med);
    if (nn(r.lag_max) && (m.lag_max === null || r.lag_max > m.lag_max)) m.lag_max = r.lag_max;
    if (nn(r.lat_max) && (m.lat_max === null || r.lat_max > m.lat_max)) m.lat_max = r.lat_max;
    if (nn(r.disk_ts) && (m.disk_ts === null || r.disk_ts >= m.disk_ts)) { m.disk_ts = r.disk_ts; m.disk_last = r.disk_last; }
  }
  m.p50_med = median(p50s);
  m.p95_med = median(p95s);
  return m;
}

const pct = (sum, w) => (w > 0 ? (sum / w) * 100 : null);

// Stats block for one node over a set of hourly rows. null when nothing counted.
export function nodeStats(label, rows, restarts, upgrades) {
  const m = mergeRows(rows);
  if (m.n === 0) return null;
  const isAmaru = label === 'amaru';
  const avg = (sum, n) => ratio(sum, n);
  const rss = avg(m.rss_sum, m.rss_n);
  return {
    checks: m.n,
    uptime_pct: round((m.n_up / m.n) * 100, 1),
    restarts,
    upgrades,
    delay: {
      source: DELAY_SOURCE[label],
      p50_ms: isAmaru ? round(m.p50_med, 0) : null,
      p95_ms: isAmaru ? round(m.p95_med, 0) : null,
      max_ms: isAmaru ? round(m.lat_max, 0) : null,
      within1_pct: round(pct(m.cdf1_wsum, m.lat_w), 1),
      within3_pct: round(pct(m.cdf3_wsum, m.lat_w), 1),
      within5_pct: round(pct(m.cdf5_wsum, m.lat_w), 1),
      blocks_measured: isAmaru ? m.lat_w : null,
      sampled_ms: isAmaru ? null : round(avg(m.last_sum, m.last_n), 0),
    },
    cpu_cores: round(avg(m.cpu_sum, m.cpu_n), 3),
    rss_gb: rss === null ? null : round(rss / 1024, 2),
    mem_pct: round(avg(m.mem_sum, m.mem_n), 1),
    disk_used_gb: round(m.disk_last, 2),
    net_in_gb_day: m.net_secs > 0 ? round(((m.rx_sum / m.net_secs) * 86400) / 1e9, 2) : null,
    net_out_gb_day: m.net_secs > 0 ? round(((m.tx_sum / m.net_secs) * 86400) / 1e9, 2) : null,
    tip_lag_s: round(avg(m.lag_sum, m.lag_n), 1),
    conns: round(avg(m.conns_sum, m.conns_n), 1),
  };
}

export function nodeStatus(meta, nowS) {
  if (!meta || !nn(meta.first_ts)) return 'waiting';
  return nowS - meta.last_ts <= LIVE_WINDOW_S ? 'live' : 'stale';
}

// meta: { label: {first_ts, last_ts, version} }, first_ts null when the label has no samples
// hourlyByLabel: { label: rows in range }, eventsByLabel: { label: [events in range] }
export function buildSummary({ range, from, nowS, meta, hourlyByLabel, eventsByLabel }) {
  const nodes = {};
  let first = null;
  let last = null;
  for (const label of NODE_ORDER) {
    const cfg = NODES[label];
    const mt = meta[label] || { first_ts: null, last_ts: null, version: null };
    const has = nn(mt.first_ts);
    if (has) {
      if (first === null || mt.first_ts < first) first = mt.first_ts;
      if (last === null || mt.last_ts > last) last = mt.last_ts;
    }
    const evs = eventsByLabel[label] || [];
    const rows = hourlyByLabel[label] || [];
    nodes[label] = {
      name: cfg.name,
      software: cfg.software,
      status: nodeStatus(mt, nowS),
      first_ts: has ? mt.first_ts : null,
      last_ts: has ? mt.last_ts : null,
      version: mt.version,
      spec: { ...cfg.spec },
      stats: nodeStats(
        label,
        rows,
        evs.filter((e) => e.kind === 'restart').length,
        evs.filter((e) => e.kind === 'upgrade').length,
      ),
    };
  }
  return { range, from, to: nowS, generated: nowS, first_ts: first, last_ts: last, nodes };
}

// Smallest bucket size (in hours) that keeps the bucket count at or under the limit.
export function chooseBucketHours(spanHours) {
  for (const b of BUCKET_HOURS) {
    if (Math.ceil(spanHours / b) <= MAX_BUCKETS) return b;
  }
  return BUCKET_HOURS[BUCKET_HOURS.length - 1];
}

export function emptySeries() {
  return {
    t: [], delay_ms: [], delay_p95_ms: [], within1: [], cpu: [], rss_gb: [], mem_pct: [],
    net_in_mb_h: [], net_out_mb_h: [], tip_lag_s: [], conns: [], up_pct: [],
  };
}

function pushPoint(series, p) {
  for (const k of Object.keys(series)) series[k].push(p[k] === undefined ? null : p[k]);
}

// One merged or hourly row to a series point.
function rowPoint(label, t, m) {
  const isAmaru = label === 'amaru';
  const rss = ratio(m.rss_sum, m.rss_n);
  const net = (sum) => (m.net_secs > 0 ? round(((sum / m.net_secs) * 3600) / 1e6, 2) : null);
  return {
    t,
    delay_ms: isAmaru ? round(m.p50_med, 1) : round(ratio(m.last_sum, m.last_n), 1),
    delay_p95_ms: isAmaru ? round(m.p95_med, 1) : null,
    within1: round(pct(m.cdf1_wsum, m.lat_w), 1),
    cpu: round(ratio(m.cpu_sum, m.cpu_n), 3),
    rss_gb: rss === null ? null : round(rss / 1024, 3),
    mem_pct: round(ratio(m.mem_sum, m.mem_n), 1),
    net_in_mb_h: net(m.rx_sum),
    net_out_mb_h: net(m.tx_sum),
    tip_lag_s: round(ratio(m.lag_sum, m.lag_n), 1),
    conns: round(ratio(m.conns_sum, m.conns_n), 1),
    up_pct: m.n > 0 ? round((m.n_up / m.n) * 100, 1) : null,
  };
}

// Hourly rows (sorted by hour) to bucketed series. bucketHours 1 gives one point per row.
export function hourlySeries(label, rows, bucketHours) {
  const series = emptySeries();
  const size = bucketHours * 3600;
  const buckets = new Map();
  for (const r of rows) {
    const start = Math.floor(r.hour / size) * size;
    if (!buckets.has(start)) buckets.set(start, []);
    buckets.get(start).push(r);
  }
  for (const start of [...buckets.keys()].sort((a, b) => a - b)) {
    const list = buckets.get(start);
    const m = mergeRows(list);
    pushPoint(series, rowPoint(label, start, m));
  }
  return series;
}

// 24h range: one point per counted raw sample.
export function rawSeries(label, samples) {
  const series = emptySeries();
  const isAmaru = label === 'amaru';
  for (const s of samples) {
    const iv = nn(s.interval_s) && s.interval_s > 0 ? s.interval_s : null;
    const rate = (b) => (nn(b) && iv ? round(((b / iv) * 3600) / 1e6, 2) : null);
    const dc = delayCounted(s);
    pushPoint(series, {
      t: s.ts,
      delay_ms: !dc ? null : isAmaru ? round(s.lat_p50_ms, 1) : round(s.lat_last_ms, 1),
      delay_p95_ms: dc && isAmaru ? round(s.lat_p95_ms, 1) : null,
      within1: dc && nn(s.cdf1) ? round(s.cdf1 * 100, 1) : null,
      cpu: round(s.cpu_cores, 3),
      rss_gb: nn(s.rss_mb) ? round(s.rss_mb / 1024, 3) : null,
      mem_pct: round(s.mem_used_pct, 1),
      net_in_mb_h: rate(s.net_rx_bytes),
      net_out_mb_h: rate(s.net_tx_bytes),
      tip_lag_s: round(s.tip_lag_s, 1),
      conns: round(s.conns, 1),
      up_pct: nn(s.node_up) ? (s.node_up === 1 ? 100 : 0) : null,
    });
  }
  return series;
}

// rawByLabel only for 24h. For other ranges hourlyByLabel is used.
// notes: parsed notes (lib/notes.js). They label events and list the notes in range.
export function buildSeries({ range, from, nowS, hourlyByLabel, rawByLabel, events, notes = [] }) {
  let step;
  let bucketHours = 1;
  if (range === '24h') step = 300;
  else if (range === '7d') step = 3600;
  else {
    const fromHour = Math.floor(from / 3600) * 3600;
    const spanHours = Math.max(1, Math.ceil((nowS - fromHour) / 3600));
    bucketHours = chooseBucketHours(spanHours);
    step = bucketHours * 3600;
  }
  const nodes = {};
  for (const label of NODE_ORDER) {
    nodes[label] = range === '24h'
      ? rawSeries(label, (rawByLabel && rawByLabel[label]) || [])
      : hourlySeries(label, hourlyByLabel[label] || [], bucketHours);
  }
  return {
    range, from, to: nowS, generated: nowS, step, nodes,
    events: events.map((e) => {
      const out = { label: e.label, ts: e.ts, kind: e.kind, version: e.version };
      const note = eventLabel(e, notes);
      if (note !== null) out.note = note;
      return out;
    }),
    notes: notesInRange(notes, from, nowS),
  };
}
