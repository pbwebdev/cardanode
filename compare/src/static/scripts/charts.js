// Hand-rolled responsive SVG line charts.
// Identity never relies on colour alone: Classic is a solid line with round markers,
// Amaru is a dashed line with square markers. Every chart has a legend and a table view.

import { el, svg, clear, isNum, num, fmtDateTime, fmtDateShort, fmtHour, NODE_ORDER } from './util.js';

const RANGE_LABEL = { '24h': '24 hours', '7d': '7 days', '30d': '30 days', all: 'all time' };
const GAP_STEPS = 2.5;
const MARKER_LIMIT = 30;
const MARGIN = { top: 26, right: 14, bottom: 28, left: 48 };

const sumParts = (a, b) => a.map((v, i) => {
  const x = isNum(v) ? v : null;
  const y = isNum(b[i]) ? b[i] : null;
  return x === null && y === null ? null : (x || 0) + (y || 0);
});

export const CHARTS = [
  {
    id: 'delay', title: 'Block delay', unit: 'ms', short: ' ms', dec: 0,
    caption: 'Amaru: median delay of the blocks in each period. Classic: delay of the latest block at each check. Lower is better.',
    lines: [
      { node: 'classic', key: 'delay_ms' },
      { node: 'amaru', key: 'delay_ms' },
      { node: 'amaru', key: 'delay_p95_ms', p95: true, name: 'Amaru, 95th percentile' },
    ],
  },
  {
    id: 'within1', title: 'Blocks within 1 second of their slot', unit: '%', short: '%', dec: 1, fixedMax: 100,
    caption: 'Share of blocks that arrived within 1 second. Higher is better.',
    lines: [{ node: 'classic', key: 'within1' }, { node: 'amaru', key: 'within1' }],
  },
  {
    id: 'cpu', title: 'CPU used by the node', unit: 'cores', short: ' cores', dec: 3,
    caption: 'Average CPU cores used by the node process.',
    lines: [{ node: 'classic', key: 'cpu' }, { node: 'amaru', key: 'cpu' }],
  },
  {
    id: 'rss', title: 'RAM used by the node', unit: 'GB', short: ' GB', dec: 2,
    caption: 'Memory held by the node process.',
    lines: [{ node: 'classic', key: 'rss_gb' }, { node: 'amaru', key: 'rss_gb' }],
  },
  {
    id: 'bandwidth', title: 'Bandwidth, whole server', unit: 'MB per hour', short: ' MB', dec: 1,
    caption: 'Data in plus data out, per hour. Counts everything on the server, not just the node.',
    lines: [
      { node: 'classic', values: (nd) => sumParts(nd.net_in_mb_h || [], nd.net_out_mb_h || []), detail: true },
      { node: 'amaru', values: (nd) => sumParts(nd.net_in_mb_h || [], nd.net_out_mb_h || []), detail: true },
    ],
    tableCols: [
      { node: 'classic', key: 'net_in_mb_h', label: 'in' },
      { node: 'classic', key: 'net_out_mb_h', label: 'out' },
      { node: 'amaru', key: 'net_in_mb_h', label: 'in' },
      { node: 'amaru', key: 'net_out_mb_h', label: 'out' },
    ],
  },
  {
    id: 'lag', title: 'Tip lag', unit: 's', short: ' s', dec: 1,
    caption: 'Seconds between the current slot and the newest block the node has, at each check. Cardano makes a block about every 20 seconds on average, so some lag is normal.',
    lines: [{ node: 'classic', key: 'tip_lag_s' }, { node: 'amaru', key: 'tip_lag_s' }],
  },
  {
    id: 'conns', title: 'Peer connections', unit: 'connections', short: '', dec: 0,
    caption: 'Open network connections held by the node process.',
    lines: [{ node: 'classic', key: 'conns' }, { node: 'amaru', key: 'conns' }],
  },
];

export function eventText(ev, names) {
  const who = (names && names[ev.label]) || ev.label;
  if (ev.kind === 'upgrade') return who + ' upgraded' + (ev.version ? ' to ' + ev.version : '');
  return who + ' restarted';
}

// Key icon: a short line with the series marker. Also used in the tooltip.
function keyIcon(node, opts) {
  const o = opts || {};
  const cls = 'key-' + node + (o.p95 ? ' p95' : '');
  const s = svg('svg', { width: 28, height: 12, viewBox: '0 0 28 12', 'aria-hidden': 'true', focusable: 'false' });
  if (o.empty) {
    s.appendChild(svg('line', { class: 'key-line key-empty', x1: 1, y1: 6, x2: 27, y2: 6 }));
    s.appendChild(node === 'classic'
      ? svg('circle', { class: 'key-empty', cx: 14, cy: 6, r: 3.5 })
      : svg('rect', { class: 'key-empty', x: 10.5, y: 2.5, width: 7, height: 7 }));
    return s;
  }
  s.appendChild(svg('line', { class: 'key-line ' + cls, x1: 1, y1: 6, x2: 27, y2: 6 }));
  if (!o.p95) {
    s.appendChild(node === 'classic'
      ? svg('circle', { class: cls, cx: 14, cy: 6, r: 4 })
      : svg('rect', { class: cls, x: 10, y: 2, width: 8, height: 8 }));
  }
  return s;
}

function niceStep(max) {
  const rough = max / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const n = rough / mag;
  const f = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return f * mag;
}

function decimalsFor(step) {
  for (let d = 0; d <= 3; d++) {
    if (Math.abs(step * Math.pow(10, d) - Math.round(step * Math.pow(10, d))) < 1e-9) return d;
  }
  return 3;
}

const TICK_STEPS = [3600, 7200, 10800, 21600, 43200, 86400, 172800, 259200, 604800, 1209600, 2592000, 5184000, 7776000, 15552000];

function timeTicks(x0, x1, maxTicks) {
  const span = x1 - x0;
  let step = TICK_STEPS[TICK_STEPS.length - 1];
  for (const s of TICK_STEPS) if (span / s <= maxTicks) { step = s; break; }
  const offset = -new Date(x0 * 1000).getTimezoneOffset() * 60;
  const ticks = [];
  for (let t = Math.ceil((x0 + offset) / step) * step - offset; t <= x1; t += step) ticks.push(t);
  return { ticks, step };
}

function tickLabel(t, step) {
  const d = new Date(t * 1000);
  if (step < 86400 && !(d.getHours() === 0 && d.getMinutes() === 0)) return fmtHour(t);
  return fmtDateShort(t);
}

class Chart {
  constructor(def) {
    this.def = def;
    this.data = null;
    this.model = null;
    this.hoverIdx = null;
    this.lastWidth = 0;
    this.build();
  }

  build() {
    const d = this.def;
    const hid = 'chart-' + d.id + '-title';
    this.legendEl = el('ul', { class: 'legend' });
    this.svgEl = svg('svg', { class: 'plot plot-focus', tabindex: '0', role: 'group', focusable: 'true' });
    this.tip = el('div', { class: 'tooltip', hidden: true });
    this.live = el('div', { class: 'sr-only', 'aria-live': 'polite', 'aria-atomic': 'true' });
    this.wrap = el('div', { class: 'plot-wrap' }, [this.svgEl, this.tip]);
    this.details = el('details');
    this.details.appendChild(el('summary', { text: 'Show the numbers as a table' }));
    this.tableHost = el('div');
    this.details.appendChild(this.tableHost);
    this.root = el('figure', { class: 'chart', 'aria-labelledby': hid }, [
      el('h3', { id: hid, text: d.title }),
      el('p', { class: 'caption', text: d.caption }),
      this.legendEl,
      this.wrap,
      this.live,
      this.details,
    ]);

    const s = this.svgEl;
    s.addEventListener('pointermove', (e) => this.onPointer(e));
    s.addEventListener('pointerdown', (e) => this.onPointer(e));
    s.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && document.activeElement !== s) this.hide(); });
    s.addEventListener('keydown', (e) => this.onKey(e));
    s.addEventListener('focus', () => {
      if (this.hoverIdx === null && this.model && this.model.times.length) this.showAt(this.model.times.length - 1, s.matches(':focus-visible'));
    });
    s.addEventListener('blur', () => this.hide());
    this.details.addEventListener('toggle', () => { if (this.details.open) this.buildTable(); });

    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => {
        const w = Math.round(this.wrap.clientWidth);
        if (w && w !== this.lastWidth) this.draw();
      });
      this.ro.observe(this.wrap);
    }
  }

  update(data) {
    this.data = data;
    this.hide();
    this.draw();
    if (this.details.open) this.buildTable();
  }

  nodeName(id) {
    const n = this.data && this.data.summary && this.data.summary.nodes && this.data.summary.nodes[id];
    return (n && n.name) || (id === 'classic' ? 'Classic' : 'Amaru');
  }

  nodeStatus(id) {
    const n = this.data && this.data.summary && this.data.summary.nodes && this.data.summary.nodes[id];
    return n ? n.status : 'waiting';
  }

  // Turn the series payload into drawable lines for this chart.
  lines() {
    const out = [];
    const nodes = (this.data.series && this.data.series.nodes) || {};
    for (const spec of this.def.lines) {
      const nd = nodes[spec.node] || {};
      const t = nd.t || [];
      const vals = spec.values ? spec.values(nd) : (nd[spec.key] || []);
      const pts = [];
      for (let i = 0; i < t.length; i++) if (isNum(t[i]) && isNum(vals[i])) pts.push({ t: t[i], v: vals[i], i });
      out.push({
        node: spec.node, p95: !!spec.p95, detail: !!spec.detail, nd,
        name: spec.name || this.nodeName(spec.node), pts,
      });
    }
    return out;
  }

  draw() {
    if (!this.data || !this.data.series) return;
    const d = this.def;
    const range = this.data.range;
    const W = Math.max(280, Math.round(this.wrap.clientWidth) || 600);
    this.lastWidth = Math.round(this.wrap.clientWidth);
    const H = W < 480 ? Math.round(W * 0.85) : Math.round(W * 0.5);
    const m = MARGIN;
    const pw = W - m.left - m.right;
    const ph = H - m.top - m.bottom;
    const series = this.data.series;
    const step = series.step || 3600;
    const lines = this.lines();
    const drawn = lines.filter((l) => l.pts.length);

    // Legend
    clear(this.legendEl);
    for (const l of lines) {
      if (!l.pts.length && l.p95) continue;
      const li = el('li');
      if (l.pts.length) {
        li.appendChild(keyIcon(l.node, { p95: l.p95 }));
        li.appendChild(document.createTextNode(l.name));
      } else {
        li.className = 'empty';
        li.appendChild(keyIcon(l.node, { empty: true }));
        li.appendChild(document.createTextNode(l.name + ': ' + (this.nodeStatus(l.node) === 'waiting' ? 'waiting for data' : 'no data in this range')));
      }
      this.legendEl.appendChild(li);
    }

    // Domains
    let firstT = Infinity;
    let lastT = -Infinity;
    for (const l of drawn) {
      firstT = Math.min(firstT, l.pts[0].t);
      lastT = Math.max(lastT, l.pts[l.pts.length - 1].t);
    }
    const hasData = drawn.length > 0;
    let x1 = isNum(series.to) && series.to > 0 ? series.to : (hasData ? lastT + step : 1);
    let x0 = isNum(series.from) && series.from > 0 ? series.from : (hasData ? firstT : 0);
    if (hasData) {
      x1 = Math.max(x1, lastT);
      // Early on, most of the window is empty. Start the axis near the first reading instead.
      if (firstT > x0 + 0.5 * (x1 - x0)) x0 = firstT - Math.max(step * 2, (x1 - firstT) * 0.1);
      else x0 = Math.min(x0, firstT);
    }
    if (x1 <= x0) x1 = x0 + step;

    let maxV = 0;
    for (const l of drawn) for (const p of l.pts) if (p.v > maxV) maxV = p.v;
    let ymax;
    let ystep;
    if (d.fixedMax) { ymax = d.fixedMax; ystep = 25; }
    else if (maxV <= 0) { ystep = 1; ymax = 4; }
    else { ystep = niceStep(maxV * 1.04); ymax = Math.ceil(maxV * 1.04 / ystep - 1e-9) * ystep; }
    const ydec = decimalsFor(ystep);

    const xOf = (t) => m.left + ((t - x0) / (x1 - x0)) * pw;
    const yOf = (v) => m.top + ph - (v / ymax) * ph;

    const s = this.svgEl;
    clear(s);
    s.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    const names = lines.filter((l) => l.pts.length && !l.p95).map((l) => l.name);
    s.setAttribute('aria-label', d.title + ' chart, ' + (RANGE_LABEL[range] || range) + (names.length ? ', ' + names.join(' and ') : ', no data')
      + (hasData ? '. Use the left and right arrow keys to read values.' : ''));

    // Y gridlines and labels
    s.appendChild(svg('text', { class: 'unit-label', x: 4, y: 14, text: d.unit }));
    if (hasData) {
      const nTicks = Math.round(ymax / ystep);
      for (let k = 0; k <= nTicks; k++) {
        const v = Math.round(k * ystep * 1e6) / 1e6;
        const y = Math.round(yOf(v)) + 0.5;
        s.appendChild(svg('line', { class: k === 0 ? 'axis-line' : 'grid-line', x1: m.left, x2: W - m.right, y1: y, y2: y }));
        s.appendChild(svg('text', { x: m.left - 8, y: y + 4, 'text-anchor': 'end', text: num(v, ydec) }));
      }
    } else {
      const y = Math.round(yOf(0)) + 0.5;
      s.appendChild(svg('line', { class: 'axis-line', x1: m.left, x2: W - m.right, y1: y, y2: y }));
    }

    // X ticks
    const tk = timeTicks(x0, x1, W < 480 ? 4 : 6);
    for (const t of tk.ticks) {
      const x = xOf(t);
      let anchor = 'middle';
      if (x < m.left + 18) anchor = 'start';
      else if (x > W - m.right - 18) anchor = 'end';
      s.appendChild(svg('line', { class: 'axis-line', x1: Math.round(x) + 0.5, x2: Math.round(x) + 0.5, y1: m.top + ph, y2: m.top + ph + 4 }));
      s.appendChild(svg('text', { x: x, y: H - 8, 'text-anchor': anchor, text: tickLabel(t, tk.step) }));
    }

    if (!hasData) {
      const allWaiting = NODE_ORDER.every((id) => this.nodeStatus(id) === 'waiting');
      s.appendChild(svg('text', { class: 'empty-msg', x: m.left + pw / 2, y: m.top + ph / 2, text: allWaiting ? 'Waiting for data' : 'No data in this range' }));
    }

    // Events
    const events = (this.data.series.events || []).filter((e) => e.ts >= x0 && e.ts <= x1);
    for (const ev of events) {
      const x = Math.round(xOf(ev.ts)) + 0.5;
      s.appendChild(svg('line', { class: 'event e-' + ev.label, x1: x, x2: x, y1: m.top - 4, y2: m.top + ph }));
      s.appendChild(ev.label === 'classic'
        ? svg('circle', { class: 'event-mark e-classic', cx: x, cy: m.top - 6, r: 3 })
        : svg('rect', { class: 'event-mark e-amaru', x: x - 3, y: m.top - 9, width: 6, height: 6 }));
    }

    // Series
    const gap = GAP_STEPS * step;
    for (const l of drawn) {
      const segs = [];
      let cur = [];
      let prev = null;
      for (const p of l.pts) {
        if (prev !== null && p.t - prev > gap) { segs.push(cur); cur = []; }
        cur.push(p);
        prev = p.t;
      }
      segs.push(cur);
      const cls = 's-' + l.node + (l.p95 ? ' p95' : '');
      const mcls = 'm-' + l.node + (l.p95 ? ' p95' : '');
      let dpath = '';
      for (const seg of segs) {
        if (seg.length < 2) continue;
        dpath += 'M' + seg.map((p) => xOf(p.t).toFixed(1) + ' ' + yOf(p.v).toFixed(1)).join('L');
      }
      if (dpath) s.appendChild(svg('path', { class: 'line ' + cls, d: dpath }));
      const markAll = l.pts.length < MARKER_LIMIT && !l.p95;
      for (const seg of segs) {
        if (seg.length >= 2 && !markAll) continue;
        if (l.p95 && seg.length >= 2) continue;
        for (const p of seg) s.appendChild(this.marker(l.node, mcls, xOf(p.t), yOf(p.v), 4));
      }
    }

    // Hover layer
    this.crosshair = svg('line', { class: 'crosshair', x1: 0, x2: 0, y1: m.top, y2: m.top + ph, visibility: 'hidden' });
    this.hoverG = svg('g', { visibility: 'hidden' });
    s.appendChild(this.crosshair);
    s.appendChild(this.hoverG);

    const times = [];
    const seen = new Set();
    for (const l of drawn) for (const p of l.pts) if (!seen.has(p.t)) { seen.add(p.t); times.push(p.t); }
    times.sort((a, b) => a - b);
    this.model = { W, H, m, pw, ph, step, x0, x1, xOf, yOf, lines: drawn, allLines: lines, times, events, hasData };
  }

  marker(node, cls, x, y, r) {
    return node === 'classic'
      ? svg('circle', { class: cls, cx: x.toFixed(1), cy: y.toFixed(1), r: r })
      : svg('rect', { class: cls, x: (x - r).toFixed(1), y: (y - r).toFixed(1), width: r * 2, height: r * 2 });
  }

  nearestIndex(svgX) {
    const mod = this.model;
    const times = mod.times;
    if (!times.length) return null;
    const t = mod.x0 + ((svgX - mod.m.left) / mod.pw) * (mod.x1 - mod.x0);
    let lo = 0;
    let hi = times.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] < t) lo = mid + 1; else hi = mid;
    }
    if (lo > 0 && Math.abs(times[lo - 1] - t) <= Math.abs(times[lo] - t)) lo -= 1;
    return lo;
  }

  onPointer(e) {
    if (!this.model || !this.model.times.length) return;
    const rect = this.svgEl.getBoundingClientRect();
    if (!rect.width) return;
    const x = (e.clientX - rect.left) * (this.model.W / rect.width);
    this.showAt(this.nearestIndex(x), false);
  }

  onKey(e) {
    const mod = this.model;
    if (!mod || !mod.times.length) return;
    const n = mod.times.length;
    let i = this.hoverIdx;
    switch (e.key) {
      case 'ArrowLeft': i = i === null ? n - 1 : Math.max(0, i - 1); break;
      case 'ArrowRight': i = i === null ? n - 1 : Math.min(n - 1, i + 1); break;
      case 'Home': i = 0; break;
      case 'End': i = n - 1; break;
      case 'Escape': this.hide(); return;
      default: return;
    }
    e.preventDefault();
    this.showAt(i, true);
  }

  hide() {
    this.hoverIdx = null;
    if (this.crosshair) this.crosshair.setAttribute('visibility', 'hidden');
    if (this.hoverG) this.hoverG.setAttribute('visibility', 'hidden');
    this.tip.hidden = true;
    clear(this.live);
  }

  showAt(idx, announce) {
    const mod = this.model;
    if (!mod || idx === null || idx === undefined) return;
    this.hoverIdx = idx;
    const t = mod.times[idx];
    const x = mod.xOf(t);
    this.crosshair.setAttribute('x1', x.toFixed(1));
    this.crosshair.setAttribute('x2', x.toFixed(1));
    this.crosshair.setAttribute('visibility', 'visible');
    clear(this.hoverG);
    this.hoverG.setAttribute('visibility', 'visible');

    const frag = document.createDocumentFragment();
    const parts = [fmtDateTime(t)];
    frag.appendChild(el('div', { class: 'tt-time', text: fmtDateTime(t) }));
    for (const l of mod.allLines) {
      if (!l.pts.length && l.p95) continue;
      let pt = null;
      let best = Infinity;
      for (const p of l.pts) {
        const dist = Math.abs(p.t - t);
        if (dist < best) { best = dist; pt = p; }
      }
      if (pt && best > mod.step) pt = null;
      const row = el('div', { class: 'tt-row' });
      row.appendChild(keyIcon(l.node, { p95: l.p95, empty: !l.pts.length }));
      if (pt) {
        const valText = num(pt.v, this.def.dec) + this.def.short;
        row.appendChild(el('span', { class: 'tt-val', text: valText }));
        row.appendChild(el('span', { class: 'tt-name', text: l.name }));
        frag.appendChild(row);
        parts.push(l.name + ' ' + valText);
        if (l.detail) {
          const inV = l.nd.net_in_mb_h && l.nd.net_in_mb_h[pt.i];
          const outV = l.nd.net_out_mb_h && l.nd.net_out_mb_h[pt.i];
          const sub = 'In ' + (isNum(inV) ? num(inV, 1) : 'no data') + ' MB, out ' + (isNum(outV) ? num(outV, 1) : 'no data') + ' MB';
          frag.appendChild(el('div', { class: 'tt-sub', text: sub }));
          parts.push(sub);
        }
        const dot = this.marker(l.node, 'hover-dot m-' + l.node, mod.xOf(pt.t), mod.yOf(pt.v), 5);
        this.hoverG.appendChild(dot);
      } else {
        row.appendChild(el('span', { class: 'tt-val nodata', text: 'No data' }));
        row.appendChild(el('span', { class: 'tt-name', text: l.name }));
        frag.appendChild(row);
        parts.push(l.name + ' no data');
      }
    }
    const names = {};
    for (const id of NODE_ORDER) names[id] = this.nodeName(id);
    for (const ev of mod.events) {
      if (ev.ts >= t && ev.ts < t + mod.step) {
        const txt = eventText(ev, names);
        frag.appendChild(el('div', { class: 'tt-event', text: txt }));
        parts.push(txt);
      }
    }
    clear(this.tip);
    this.tip.appendChild(frag);
    this.tip.hidden = false;

    // Position: beside the crosshair, flipped when there is no room.
    const rect = this.svgEl.getBoundingClientRect();
    const scale = rect.width ? rect.width / mod.W : 1;
    const wrapW = this.wrap.clientWidth;
    const tw = this.tip.offsetWidth;
    let left = x * scale + 14;
    if (left + tw > wrapW - 2) left = x * scale - tw - 14;
    this.tip.style.left = Math.max(2, left) + 'px';
    this.tip.style.top = Math.round(mod.m.top * scale + 4) + 'px';

    if (announce) this.live.textContent = parts.join('. ');
    else clear(this.live);
  }

  buildTable() {
    clear(this.tableHost);
    if (!this.data || !this.data.series) return;
    const d = this.def;
    const nodes = this.data.series.nodes || {};
    let cols;
    if (d.tableCols) {
      cols = d.tableCols.map((c) => ({ node: c.node, vals: (nodes[c.node] || {})[c.key] || [], head: this.nodeName(c.node) + ' ' + c.label + ' (' + d.unit + ')' }));
    } else {
      cols = d.lines.map((l) => {
        const nd = nodes[l.node] || {};
        return { node: l.node, vals: l.values ? l.values(nd) : (nd[l.key] || []), head: (l.name || this.nodeName(l.node)) + ' (' + d.unit + ')' };
      });
    }
    const rows = new Map();
    cols.forEach((c, ci) => {
      const t = (nodes[c.node] || {}).t || [];
      for (let i = 0; i < t.length; i++) {
        if (!isNum(t[i]) || !isNum(c.vals[i])) continue;
        const key = t[i];
        if (!rows.has(key)) rows.set(key, new Array(cols.length).fill(null));
        rows.get(key)[ci] = c.vals[i];
      }
    });
    const keys = Array.from(rows.keys()).sort((a, b) => b - a);
    if (!keys.length) {
      this.tableHost.appendChild(el('p', { class: 'note', text: 'No data to show in this range.' }));
      return;
    }
    const table = el('table');
    table.appendChild(el('caption', { text: d.title + ', ' + (RANGE_LABEL[this.data.range] || this.data.range) + ', newest first' }));
    const hr = el('tr', null, [el('th', { scope: 'col', text: 'Time' })].concat(cols.map((c) => el('th', { scope: 'col', text: c.head }))));
    table.appendChild(el('thead', null, [hr]));
    const body = el('tbody');
    for (const k of keys) {
      const cells = rows.get(k).map((v) => (v === null ? el('td', null, [el('span', { class: 'nodata', text: 'No data' })]) : el('td', { text: num(v, d.dec) })));
      body.appendChild(el('tr', null, [el('th', { scope: 'row', text: fmtDateTime(k) })].concat(cells)));
    }
    table.appendChild(body);
    const scroll = el('div', { class: 'table-scroll', tabindex: '0', role: 'region', 'aria-label': d.title + ' table' }, [table]);
    this.tableHost.appendChild(scroll);
  }
}

export function createCharts(grid) {
  const charts = CHARTS.map((def) => new Chart(def));
  for (const c of charts) grid.appendChild(c.root);
  return {
    update(summary, series, range) {
      const data = { summary, series, range };
      for (const c of charts) c.update(data);
    },
  };
}
