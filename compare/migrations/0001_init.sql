-- Raw readings, one row per logger sample. Idempotent on (label, ts).
CREATE TABLE IF NOT EXISTS samples (
  label TEXT NOT NULL CHECK (label IN ('amaru','classic')),
  ts INTEGER NOT NULL,
  interval_s INTEGER, node_up INTEGER, restarts INTEGER, uptime_s INTEGER, version TEXT,
  cpu_cores REAL, rss_mb REAL, mem_used_pct REAL, load1 REAL,
  net_rx_bytes INTEGER, net_tx_bytes INTEGER, conns INTEGER, disk_used_gb REAL,
  tip_slot INTEGER, block_height INTEGER, tip_lag_s INTEGER, blocks INTEGER,
  delay_source TEXT, lat_p50_ms REAL, lat_p95_ms REAL, lat_max_ms REAL, lat_last_ms REAL,
  lat_samples INTEGER, cdf1 REAL, cdf3 REAL, cdf5 REAL, catchup_blocks INTEGER,
  warn INTEGER, err INTEGER, collector TEXT, received_at INTEGER NOT NULL,
  PRIMARY KEY (label, ts)
) WITHOUT ROWID;

-- Hourly rollups, rebuilt for the hours each ingest batch touches.
CREATE TABLE IF NOT EXISTS hourly (
  label TEXT NOT NULL, hour INTEGER NOT NULL,
  n INTEGER NOT NULL, n_up INTEGER NOT NULL,
  cpu_sum REAL, cpu_n INTEGER, rss_sum REAL, rss_n INTEGER, mem_sum REAL, mem_n INTEGER,
  rx_sum INTEGER, tx_sum INTEGER, net_secs INTEGER,
  conns_sum REAL, conns_n INTEGER, lag_sum REAL, lag_n INTEGER, lag_max INTEGER,
  disk_last REAL, disk_ts INTEGER, blocks_sum INTEGER,
  lat_w INTEGER, cdf1_wsum REAL, cdf3_wsum REAL, cdf5_wsum REAL,
  p50_med REAL, p95_med REAL, lat_max REAL,
  last_sum REAL, last_n INTEGER, catchup_sum INTEGER,
  PRIMARY KEY (label, hour)
) WITHOUT ROWID;

-- Restarts and upgrades seen in the sample stream.
CREATE TABLE IF NOT EXISTS events (
  label TEXT NOT NULL, ts INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('restart','upgrade')), version TEXT,
  PRIMARY KEY (label, ts, kind)
) WITHOUT ROWID;
