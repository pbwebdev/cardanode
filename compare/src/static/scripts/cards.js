// Node cards: one per relay, Classic first. Everything from data goes in as text.

import { el, svg, clear, isNum, num, fmtRelative, NODE_ORDER } from './util.js';

const NO_DATA = 'No data';

function noData() {
  return el('span', { class: 'nodata', text: NO_DATA });
}

// A row: label, value (string, node or null), optional small note under the value, optional note under the label.
function row(label, value, valueNote, labelNote) {
  const dt = el('dt', null, [label, labelNote ? el('span', { class: 'dt-note', text: labelNote }) : null]);
  const dd = el('dd');
  if (value === null || value === undefined) dd.appendChild(noData());
  else dd.appendChild(typeof value === 'string' ? document.createTextNode(value) : value);
  if (valueNote && value !== null && value !== undefined) dd.appendChild(el('span', { class: 'unit-note', text: valueNote }));
  return el('div', { class: 'row' }, [dt, dd]);
}

function group(title, rows) {
  return el('div', { class: 'group' }, [el('h4', { text: title }), el('dl', null, rows)]);
}

const pct = (v) => (isNum(v) ? num(v, 1) + '%' : null);
const ms = (v) => (isNum(v) ? num(v, 0) + ' ms' : null);
const gb = (v, d) => (isNum(v) ? num(v, d) + ' GB' : null);

function cpuText(stats, spec) {
  if (!isNum(stats.cpu_cores)) return null;
  const d = stats.cpu_cores < 0.1 ? 3 : 2;
  return num(stats.cpu_cores, d) + ' of ' + spec.cpu + ' cores';
}

export function keySwatch(id) {
  // Short line key, same dash and marker as the chart. Decorative: the heading carries the name.
  const s = svg('svg', { class: 'key-swatch key-' + id, width: 28, height: 12, viewBox: '0 0 28 12', 'aria-hidden': 'true', focusable: 'false' });
  const cls = 'key-' + id;
  s.appendChild(svg('line', { class: 'key-line ' + cls, x1: 1, y1: 6, x2: 27, y2: 6 }));
  if (id === 'classic') s.appendChild(svg('circle', { class: cls, cx: 14, cy: 6, r: 4 }));
  else s.appendChild(svg('rect', { class: cls, x: 10, y: 2, width: 8, height: 8 }));
  return s;
}

function statusBadge(node, nowSec) {
  let text;
  let cls;
  if (node.status === 'live') { text = 'Live'; cls = 'badge-live'; }
  else if (node.status === 'stale' && isNum(node.last_ts)) { text = 'Last reading ' + fmtRelative(node.last_ts, nowSec); cls = 'badge-stale'; }
  else { text = 'Waiting for data'; cls = 'badge-waiting'; }
  return el('span', { class: 'badge ' + cls, text: text });
}

function buildCard(id, node, nowSec) {
  const spec = node.spec || {};
  const head = el('div', { class: 'card-head' }, [
    el('div', null, [
      el('h3', null, [keySwatch(id), node.name || id]),
      el('p', { class: 'software', text: node.software ? node.software + (node.version ? ' ' + node.version : '') : '' }),
    ]),
    statusBadge(node, nowSec),
  ]);
  const card = el('article', { class: 'card card-' + id }, [head]);
  const s = node.stats;

  if (!s) {
    const msg = node.status === 'waiting'
      ? "This relay's logger isn't connected yet. Its figures show here once the first readings arrive."
      : 'No readings in this range.';
    card.appendChild(el('p', { class: 'waiting-note', text: msg }));
  } else {
    const d = s.delay || {};
    const delayRows = [
      row('Blocks within 1 s of their slot', pct(d.within1_pct)),
      row('Within 3 s', pct(d.within3_pct)),
      row('Within 5 s', pct(d.within5_pct)),
    ];
    if (id === 'classic') {
      delayRows.push(row('Median and 95th percentile', el('span', { class: 'nodata', text: 'Not reported by cardano-node' })));
      delayRows.push(row('Latest block at each check, average', ms(d.sampled_ms)));
    } else {
      delayRows.push(row('Median delay', ms(d.p50_ms)));
      delayRows.push(row('95th percentile', ms(d.p95_ms)));
      delayRows.push(row('Blocks measured', isNum(d.blocks_measured) ? num(d.blocks_measured, 0) : null));
    }
    card.appendChild(group('Block delay', delayRows));

    card.appendChild(group('Running', [
      row('Uptime', pct(s.uptime_pct), null, 'share of 5-minute checks'),
      row('Restarts', isNum(s.restarts) ? num(s.restarts, 0) : null),
      row('Checks received', isNum(s.checks) ? num(s.checks, 0) : null),
    ]));

    card.appendChild(group('Server use', [
      row('CPU used by the node', cpuText(s, spec)),
      row('RAM used by the node', gb(s.rss_gb, 2)),
      row('Server RAM in use', pct(s.mem_pct), null, 'whole server'),
      row('Disk used', isNum(s.disk_used_gb) ? num(s.disk_used_gb, 1) + ' of ' + spec.disk_gb + ' GB' : null),
      row('Download per day', gb(s.net_in_gb_day, 2), null, 'whole server'),
      row('Upload per day', gb(s.net_out_gb_day, 2), null, 'whole server'),
      row('Peer connections', isNum(s.conns) ? num(s.conns, 0) : null, null, 'average'),
      row('Tip lag', isNum(s.tip_lag_s) ? num(s.tip_lag_s, 1) + ' s' : null, null, 'average'),
    ]));
  }

  card.appendChild(group('Server and cost', [
    row('Monthly price', isNum(spec.price_usd_month) ? 'US$' + num(spec.price_usd_month, 0) : null),
    row('CPU', isNum(spec.cpu) ? spec.cpu + ' cores' : null),
    row('RAM', isNum(spec.ram_gb) ? spec.ram_gb + ' GB' : null),
    row('Disk', isNum(spec.disk_gb) ? spec.disk_gb + ' GB' : null),
  ]));
  return card;
}

export function renderCards(container, summary) {
  clear(container);
  const nowSec = Math.floor(Date.now() / 1000);
  for (const id of NODE_ORDER) {
    const node = summary.nodes && summary.nodes[id];
    if (node) container.appendChild(buildCard(id, node, nowSec));
  }
}
