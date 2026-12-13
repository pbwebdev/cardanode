// Figures for the social card. Pure.
// Built from the 7d summary and 7d series (one point per hour), so the card
// needs no queries of its own.
//
// Node RAM and node CPU are the median of the hourly averages, not the mean,
// so a few odd hours (a node rebuilding its database after a crash, say) don't
// drag the figure. Blocks within 1 s comes from the summary, which already
// leaves out catch-up and out-of-sync readings.
//
// After a ledger change (config LEDGER), a relay's node RAM and CPU count only
// from the first full hour after it settled, until 7 days have passed.
// usage_from is then that hour, so the card can say so.
import { NODE_ORDER, LEDGER } from './config.js';
import { median, round } from './stats.js';

const nn = (v) => typeof v === 'number' && Number.isFinite(v);

function toSec(iso) {
  if (typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

// The ledger entry in force at ts, or null.
export function ledgerAt(history, ts) {
  let cur = null;
  for (const e of history || []) {
    if (e.from === null || e.from === undefined) { cur = e; continue; }
    const f = toSec(e.from);
    if (f !== null && ts >= f) cur = e;
  }
  return cur;
}

// Start of the usage window for a relay: the first full hour after the latest
// ledger change settled, when that is inside the range. null means the whole range.
export function usageFrom(history, from, to) {
  let start = null;
  for (const e of history || []) {
    const f = toSec(e.from);
    if (f === null || f > to) continue;
    const s = toSec(e.settled);
    const at = s === null ? f : s;
    start = Math.ceil(at / 3600) * 3600;
  }
  return start !== null && start > from ? start : null;
}

// How long a rendered card may be cached, in seconds. A missing figure: 10
// minutes, so it fills in once readings arrive. Under a day of readings since a
// ledger change: an hour, so the figures firm up as hours are added. Else a day.
export function cardMaxAge(card) {
  const nodes = Object.values((card && card.nodes) || {});
  if (!nodes.length || nodes.some((n) => n.rss_gb === null || n.cpu_cores === null || n.within1_pct === null)) return 600;
  if (nodes.some((n) => n.usage_from !== null && n.hours < 24)) return 3600;
  return 86400;
}

export function cardFigures(summary, series, ledger = LEDGER) {
  const nodes = {};
  const from = summary && nn(summary.from) ? summary.from : null;
  const to = summary && nn(summary.to) ? summary.to : null;
  for (const label of NODE_ORDER) {
    const n = (summary && summary.nodes && summary.nodes[label]) || null;
    const s = (series && series.nodes && series.nodes[label]) || null;
    const history = ledger[label] || [];
    const entry = to === null ? null : ledgerAt(history, to);
    const since = from === null || to === null ? null : usageFrom(history, from, to);
    const rss = [];
    const cpu = [];
    if (s && Array.isArray(s.t)) {
      s.t.forEach((t, i) => {
        if (since !== null && t < since) return;
        if (Array.isArray(s.rss_gb) && nn(s.rss_gb[i])) rss.push(s.rss_gb[i]);
        if (Array.isArray(s.cpu) && nn(s.cpu[i])) cpu.push(s.cpu[i]);
      });
    }
    const stats = n && n.stats;
    nodes[label] = {
      name: n ? n.name : label,
      software: n ? n.software : null,
      version: n ? n.version : null,
      spec: n ? { ...n.spec } : null,
      ledger: entry ? entry.value : null,
      usage_from: since,
      hours: rss.length,
      rss_gb: rss.length ? round(median(rss), 2) : null,
      cpu_cores: cpu.length ? round(median(cpu), 3) : null,
      within1_pct: stats && stats.delay && nn(stats.delay.within1_pct) ? stats.delay.within1_pct : null,
    };
  }
  return { from, to, nodes };
}
