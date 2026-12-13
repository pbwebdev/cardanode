// The only source of node names and specs. Public data, safe to ship.
export const NODES = {
  classic: { name: 'Classic', software: 'cardano-node', spec: { price_usd_month: 96, cpu: 6, ram_gb: 16, disk_gb: 320 } },
  amaru:   { name: 'Amaru',   software: 'Amaru',        spec: { price_usd_month: 24, cpu: 2, ram_gb: 4,  disk_gb: 80 } },
};
export const NODE_ORDER = ['classic', 'amaru'];

// Ledger storage line on the social card, e.g. 'in memory' or 'on disk (LSM)'.
// null hides the line. Set it only once the setup is confirmed.
export const LEDGER = { classic: null, amaru: null };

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
