// Tiny static server with mocked /api/summary and /api/series, for looking at the front end.
//
//   node compare/test/frontend/serve.mjs [port] [full|waiting]
//
// full:    both relays have about 40 days of synthetic data, with a gap, restarts and upgrades.
// waiting: Classic has no data (the real state at launch), Amaru has about 6 hours.
// Switch at runtime with /__mode/full and /__mode/waiting (plain GET).
// Add ?fail=1 to an API path to see the error state, for example by calling /__fail/on and /__fail/off.
//
// It also mimics the Worker: it injects the summary into #initial-summary and sends the same
// Content-Security-Policy as the live site, so inline script or style mistakes show up as console errors.
// Synthetic data only. Nothing here is real.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const STATIC = path.resolve(here, '../../src/static');
const ROOT_STATIC = path.resolve(here, '../../../src/static');
const PORT = Number(process.argv[2]) || 8790;
let mode = process.argv[3] === 'waiting' ? 'waiting' : 'full';
let failing = false;

const CSP = "default-src 'self'; script-src 'self' https://www.googletagmanager.com; style-src 'self'; img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com; connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

// ---------- synthetic data ----------

const SPECS = {
  classic: { name: 'Classic', software: 'cardano-node', spec: { price_usd_month: 96, cpu: 6, ram_gb: 16, disk_gb: 320 } },
  amaru: { name: 'Amaru', software: 'Amaru', spec: { price_usd_month: 24, cpu: 2, ram_gb: 4, disk_gb: 80 } },
};
const ORDER = ['classic', 'amaru'];
const RANGE_SECS = { '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 };

function rnd(seed) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function build(now, modeName) {
  const grid = Math.floor(now / 300) * 300;
  const waiting = modeName === 'waiting';
  const dataStart = {
    classic: waiting ? null : grid - 40 * 86400,
    amaru: waiting ? grid - 6 * 3600 : grid - 40 * 86400,
  };
  const gaps = waiting ? { classic: [], amaru: [] } : {
    classic: [[grid - 9 * 3600, grid - 6 * 3600], [grid - 3 * 86400 - 7200, grid - 3 * 86400 + 5 * 3600]],
    amaru: [[grid - 15 * 86400, grid - 15 * 86400 + 7200]],
  };
  const events = waiting
    ? [{ label: 'amaru', ts: grid - 2 * 3600 - 130, kind: 'restart', version: null }]
    : [
      { label: 'amaru', ts: grid - 9 * 3600 + 20, kind: 'restart', version: null },
      { label: 'amaru', ts: grid - 5 * 86400 + 600, kind: 'upgrade', version: '10.12.20261207' },
      { label: 'classic', ts: grid - 2 * 86400 - 400, kind: 'restart', version: null },
      { label: 'classic', ts: grid - 12 * 86400 + 300, kind: 'upgrade', version: '10.5.2' },
    ];

  const raw = { classic: [], amaru: [] };
  for (const id of ORDER) {
    if (dataStart[id] === null) continue;
    const off = id === 'classic' ? 40 : 0;
    for (let t = dataStart[id] + off; t <= grid; t += 300) {
      if (gaps[id].some(([a, b]) => t >= a && t < b)) continue;
      const k = t / 300;
      const day = Math.sin((t / 86400) * 2 * Math.PI);
      const n = (s) => rnd(k * 7 + s) - 0.5;
      const c = id === 'classic';
      raw[id].push({
        t,
        delay_ms: c ? 260 + 60 * day + 80 * n(1) : 172 + 20 * day + 25 * n(2),
        delay_p95_ms: c ? null : 285 + 30 * day + 40 * n(3),
        within1: c ? Math.min(100, 97.5 + 2 * n(4)) : Math.min(100, 99.6 + 0.8 * n(5)),
        cpu: c ? 0.28 + 0.06 * day + 0.05 * n(6) : 0.012 + 0.006 * day + 0.004 * n(7),
        rss_gb: c ? 7.4 + 0.3 * n(8) + (t - grid + 40 * 86400) / (40 * 86400) * 0.6 : 0.17 + 0.02 * n(9) + (t - grid + 40 * 86400) / (40 * 86400) * 0.05,
        mem_pct: c ? 52 + 3 * n(10) : 13.5 + 0.6 * n(11),
        net_in_mb_h: c ? 95 + 15 * day + 12 * n(12) : 17 + 3 * day + 2.5 * n(13),
        net_out_mb_h: c ? 61 + 10 * day + 9 * n(14) : 3.4 + 0.8 * n(15),
        tip_lag_s: Math.max(1, 28 + 18 * n(16) * 2),
        conns: c ? 41 + 4 * n(17) : 22 + 3 * n(18),
        up_pct: 100,
      });
    }
  }

  const KEYS = ['delay_ms', 'delay_p95_ms', 'within1', 'cpu', 'rss_gb', 'mem_pct', 'net_in_mb_h', 'net_out_mb_h', 'tip_lag_s', 'conns', 'up_pct'];
  const DEC = { delay_ms: 0, delay_p95_ms: 0, within1: 1, cpu: 3, rss_gb: 2, mem_pct: 1, net_in_mb_h: 1, net_out_mb_h: 1, tip_lag_s: 0, conns: 0, up_pct: 1 };
  const round = (v, d) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);

  function series(range) {
    let from;
    let step;
    if (range === '24h') { from = grid - 86400; step = 300; }
    else if (range === '7d') { from = grid - 7 * 86400; step = 3600; }
    else {
      from = range === '30d' ? grid - 30 * 86400 : Math.min(...ORDER.map((i) => dataStart[i]).filter((v) => v !== null));
      const hours = Math.ceil((grid - from) / 3600);
      const b = [1, 2, 3, 4, 6, 8, 12, 24].find((x) => Math.ceil(hours / x) <= 360) || 24;
      step = b * 3600;
    }
    const nodes = {};
    for (const id of ORDER) {
      const out = { t: [] };
      for (const k of KEYS) out[k] = [];
      const buckets = new Map();
      for (const s of raw[id]) {
        if (s.t < from) continue;
        const key = range === '24h' ? s.t : Math.floor(s.t / step) * step;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(s);
      }
      for (const key of Array.from(buckets.keys()).sort((a, b) => a - b)) {
        const list = buckets.get(key);
        out.t.push(key);
        for (const k of KEYS) {
          const vals = list.map((s) => s[k]).filter((v) => v !== null);
          out[k].push(vals.length ? round(vals.reduce((a, b) => a + b, 0) / vals.length, DEC[k]) : null);
        }
      }
      nodes[id] = out;
    }
    return { range, from, to: grid, generated: now, step, nodes, events: events.filter((e) => e.ts >= from) };
  }

  function summary(range) {
    const from = range === 'all'
      ? Math.min(...ORDER.map((i) => dataStart[i]).filter((v) => v !== null))
      : grid - RANGE_SECS[range];
    const nodes = {};
    let first = null;
    let last = null;
    for (const id of ORDER) {
      const list = raw[id];
      const base = { name: SPECS[id].name, software: SPECS[id].software, spec: SPECS[id].spec };
      if (!list.length) {
        nodes[id] = { ...base, status: 'waiting', first_ts: null, last_ts: null, version: null, stats: null };
        continue;
      }
      const inRange = list.filter((s) => s.t >= from);
      const f = list[0].t;
      const l = list[list.length - 1].t;
      first = first === null ? f : Math.min(first, f);
      last = last === null ? l : Math.max(last, l);
      const avg = (k) => {
        const v = inRange.map((s) => s[k]).filter((x) => x !== null);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      };
      const evs = events.filter((e) => e.label === id && e.ts >= from);
      const c = id === 'classic';
      const version = c ? '10.5.2' : (events.some((e) => e.label === 'amaru' && e.kind === 'upgrade') ? '0.0.2' : '0.0.1');
      const stats = inRange.length ? {
        checks: inRange.length,
        uptime_pct: 99.8,
        restarts: evs.filter((e) => e.kind === 'restart').length,
        upgrades: evs.filter((e) => e.kind === 'upgrade').length,
        delay: {
          source: c ? 'cardano-node-fetch-cdf' : 'amaru-adopt',
          p50_ms: c ? null : round(avg('delay_ms'), 0),
          p95_ms: c ? null : round(avg('delay_p95_ms'), 0),
          max_ms: c ? null : 703,
          within1_pct: round(avg('within1'), 1),
          within3_pct: 100,
          within5_pct: 100,
          blocks_measured: c ? null : inRange.length * 15,
          sampled_ms: c ? round(avg('delay_ms'), 0) : null,
        },
        cpu_cores: round(avg('cpu'), 3),
        rss_gb: round(avg('rss_gb'), 2),
        mem_pct: round(avg('mem_pct'), 1),
        disk_used_gb: c ? 214.37 : 22.2,
        net_in_gb_day: round(avg('net_in_mb_h') * 24 / 1000, 2),
        net_out_gb_day: round(avg('net_out_mb_h') * 24 / 1000, 2),
        tip_lag_s: round(avg('tip_lag_s'), 1),
        conns: round(avg('conns'), 1),
      } : null;
      nodes[id] = { ...base, status: now - l <= 1200 ? 'live' : 'stale', first_ts: f, last_ts: l, version, stats };
    }
    return { range, from, to: grid, generated: now, first_ts: first, last_ts: last, nodes };
  }

  return { series, summary };
}

// ---------- server ----------

function injectSummary(html, summary) {
  const json = JSON.stringify(summary)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return html.replace(/(<script type="application\/json" id="initial-summary">)null(<\/script>)/, '$1' + json + '$2');
}

function validRange(r) {
  return r === '24h' || r === '7d' || r === '30d' || r === 'all';
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP });
  res.end(JSON.stringify(body));
}

function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath).replace(/\\/g, '/');
  if (clean.includes('..')) return null;
  const candidates = [];
  if (clean.startsWith('/fonts/')) candidates.push(path.join(ROOT_STATIC, clean));
  else {
    candidates.push(path.join(STATIC, clean));
    // Files that the real build copies in from the repo root.
    candidates.push(path.join(ROOT_STATIC, clean));
  }
  for (let c of candidates) {
    if (c.endsWith(path.sep) || c.endsWith('/')) c = path.join(c, 'index.html');
    else if (fs.existsSync(c) && fs.statSync(c).isDirectory()) c = path.join(c, 'index.html');
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      if (c.startsWith(ROOT_STATIC) && !/^\/(fonts\/|favicon|apple-touch|scripts\/consent\.js|styles\/consent\.css)/.test(clean)) continue;
      return c;
    }
  }
  return null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  const now = Math.floor(Date.now() / 1000);

  if (p.startsWith('/__mode/')) { mode = p.endsWith('waiting') ? 'waiting' : 'full'; return sendJson(res, 200, { mode }); }
  if (p.startsWith('/__fail/')) { failing = p.endsWith('on'); return sendJson(res, 200, { failing }); }

  if (p === '/api/summary' || p === '/api/series') {
    if (failing) return sendJson(res, 500, { error: 'mock failure' });
    const range = url.searchParams.get('range') || '7d';
    if (!validRange(range)) return sendJson(res, 400, { error: 'bad_range' });
    const data = build(now, mode);
    return sendJson(res, 200, p === '/api/summary' ? data.summary(range) : data.series(range));
  }
  if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'not_found' });

  const file = resolveFile(p);
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Security-Policy': CSP });
    return res.end('Not found');
  }
  const ext = path.extname(file).toLowerCase();
  const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff' };
  if (ext === '.html') {
    let html = fs.readFileSync(file, 'utf8');
    if (p === '/' || p === '/index.html') {
      const q = url.searchParams.get('range');
      html = injectSummary(html, build(now, mode).summary(validRange(q) ? q : '7d'));
    }
    res.writeHead(200, headers);
    return res.end(html);
  }
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('Mock compare server on http://localhost:' + PORT + '/ (mode: ' + mode + ')');
});
