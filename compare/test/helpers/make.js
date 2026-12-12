// Test sample builders. Synthetic values only.
export const T0 = 1797033600; // an hour boundary (divisible by 3600)

export function amaru(ts, over = {}) {
  return {
    v: 1, collector: '1.1.0', ts, label: 'amaru', kind: 'amaru', cores: 99, mem_used_pct: 13.5, load1: 0.1,
    interval_s: 300, node_up: true, restarts: 0, uptime_s: 100000 + (ts - T0), rss_mb: 111, conns: 22,
    cpu_cores: 0.01, cpu_pct_machine: 1.1, net_rx_bytes: 300000, net_tx_bytes: 60000,
    disk_used_gb: 22.2, disk_total_gb: 1234.5, version: '0.0.1', tip_slot: 100000000,
    block_height: 10000000, lat_p50_ms: 200, lat_p95_ms: 300, lat_max_ms: 400, cdf1: 1.0, cdf3: 1.0, cdf5: 1.0,
    lat_samples: 10, catchup_blocks: 0, warn: 0, err: 0, delay_source: 'amaru-adopt', tip_lag_s: 30, blocks: 10,
    ...over,
  };
}

export function classic(ts, over = {}) {
  return {
    v: 1, collector: '1.1.0', ts, label: 'classic', kind: 'cardano-node', cores: 6, mem_used_pct: 70, load1: 1,
    interval_s: 300, node_up: true, restarts: 0, uptime_s: 5000 + (ts - T0), rss_mb: 12288, conns: 40,
    cpu_cores: 1.0, cpu_pct_machine: 16, net_rx_bytes: 900000, net_tx_bytes: 400000,
    disk_used_gb: 200, disk_total_gb: 320, version: '10.5.1', tip_slot: 100000000, block_height: 10000000,
    tip_lag_s: 20, cdf1: 0.9, cdf3: 0.99, cdf5: 1.0, lat_last_ms: 1000, prom_ok: true,
    ...over,
  };
}
