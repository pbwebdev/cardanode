// Figures for the social card. Pure.
// Built from the 7d summary and 7d series (one point per hour), so the card
// needs no queries of its own.
//
// Node RAM and node CPU are the median of the hourly averages, not the mean,
// so a few odd hours (a node rebuilding its database after a crash, say) don't
// drag the figure. Blocks within 1 s comes from the summary, which already
// leaves out catch-up and out-of-sync readings.
import { NODE_ORDER, LEDGER } from './config.js';
import { median, round } from './stats.js';

const nn = (v) => typeof v === 'number' && Number.isFinite(v);

export function cardFigures(summary, series) {
  const nodes = {};
  for (const label of NODE_ORDER) {
    const n = (summary && summary.nodes && summary.nodes[label]) || null;
    const s = (series && series.nodes && series.nodes[label]) || null;
    const rss = s && Array.isArray(s.rss_gb) ? s.rss_gb.filter(nn) : [];
    const cpu = s && Array.isArray(s.cpu) ? s.cpu.filter(nn) : [];
    const stats = n && n.stats;
    nodes[label] = {
      name: n ? n.name : label,
      software: n ? n.software : null,
      version: n ? n.version : null,
      spec: n ? { ...n.spec } : null,
      ledger: LEDGER[label] || null,
      hours: rss.length,
      rss_gb: rss.length ? round(median(rss), 2) : null,
      cpu_cores: cpu.length ? round(median(cpu), 3) : null,
      within1_pct: stats && stats.delay && nn(stats.delay.within1_pct) ? stats.delay.within1_pct : null,
    };
  }
  return { from: summary ? summary.from : null, to: summary ? summary.to : null, nodes };
}
