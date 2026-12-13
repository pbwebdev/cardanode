// The only source of node names and specs. Public data, safe to ship.
export const NODES = {
  classic: { name: 'Classic', software: 'cardano-node', spec: { price_usd_month: 96, cpu: 6, ram_gb: 16, disk_gb: 320 } },
  amaru:   { name: 'Amaru',   software: 'Amaru',        spec: { price_usd_month: 24, cpu: 2, ram_gb: 4,  disk_gb: 80 } },
};
export const NODE_ORDER = ['classic', 'amaru'];

// Where each relay keeps its ledger, for the LEDGER line on the social card.
// A history: each entry applies from `from` (UTC, ISO ending in Z; null for
// the start). `settled` is the first reading back at the tip after a change.
// From `settled` until 7 days have passed, the card counts that relay's node
// RAM and CPU only from the first full hour after it, and says so on the card.
// Amaru keeps its ledger in an on-disk store (checked 14 Dec 2026).
// The notes for these changes are in src/notes-data.js and must use the same times.
export const LEDGER = {
  classic: [
    { from: null, value: 'in memory' },
    // PLACEHOLDER times (a date that has not come yet, so nothing shows early):
    // replace with the real switch time and back-at-tip time before this goes live.
    { from: '2026-12-31T00:00:00Z', settled: '2026-12-31T00:30:00Z', value: 'on disk (LSM)' },
  ],
  amaru: [{ from: null, value: 'on disk' }],
};

// Delay source is derived from the token's label, never trusted from the logger.
export const DELAY_SOURCE = { amaru: 'amaru-adopt', classic: 'cardano-node-fetch-cdf' };

export const RANGE_SECONDS = { '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400, all: null };
export const DEFAULT_RANGE = '7d';

export const MIN_INTERVAL_S = 60;          // samples closer together than this are manual runs
export const MIN_TS = 1767225600;          // 2026-01-01
export const TS_FUTURE_SLACK_S = 600;
export const MAX_BATCH = 500;
export const MAX_BODY_BYTES = 1024 * 1024;
export const LIVE_WINDOW_S = 20 * 60;
export const MAX_BUCKETS = 360;
export const BUCKET_HOURS = [1, 2, 3, 4, 6, 8, 12, 24];
export const CACHE_TTL_S = 300;
