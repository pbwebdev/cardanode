// Restart and upgrade detection. Pure.

// prev: { uptime_s, version } last known values before the window (nulls allowed).
// samples: every sample in the window in ts order (manual runs included).
export function detectEvents(label, prev, samples) {
  let lastUptime = prev && prev.uptime_s !== undefined ? prev.uptime_s : null;
  let lastVersion = prev && prev.version !== undefined ? prev.version : null;
  const events = [];
  const ordered = [...samples].sort((a, b) => a.ts - b.ts);
  for (const s of ordered) {
    if (s.uptime_s !== null && s.uptime_s !== undefined) {
      if (lastUptime !== null && s.uptime_s < lastUptime) {
        events.push({ label, ts: s.ts, kind: 'restart', version: null });
      }
      lastUptime = s.uptime_s;
    }
    if (s.version !== null && s.version !== undefined) {
      if (lastVersion !== null && s.version !== lastVersion) {
        events.push({ label, ts: s.ts, kind: 'upgrade', version: s.version });
      }
      lastVersion = s.version;
    }
  }
  return events;
}
