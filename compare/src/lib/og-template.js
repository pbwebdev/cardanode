/*
  Social card layout shared by the Worker (og.js) and the build script that
  makes the static fallback (scripts/build-og-default.mjs).
  Pure functions: they return satori element trees (plain objects, no JSX).
  mode 'live' shows figures, mode 'default' shows the cost line only.
*/

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

// Series colours (dark mode values from the site palette), used only for the
// short line keys. Text is never drawn in a series colour.
const CLASSIC_KEY = '#338ced';
const AMARU_KEY = '#e76624';

const WHITE = '#ffffff';
const SOFT = '#e3ebff'; // near white, well above 4.5:1 on the card background

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function h(type, style, ...children) {
  const kids = children.flat().filter((c) => c !== null && c !== undefined && c !== false);
  return { type, props: { style, children: kids.length === 1 ? kids[0] : kids } };
}

const text = (style, str) => h('div', { display: 'flex', flexShrink: 0, ...style }, String(str));

export function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : null);

function lineKey(color, dashed) {
  return h('div', {
    display: 'flex',
    width: 72,
    height: 0,
    borderTopWidth: 6,
    borderTopStyle: dashed ? 'dashed' : 'solid',
    borderTopColor: color,
    marginTop: 12,
  });
}

function costLine(spec) {
  return `US$${spec.price_usd_month} a month · ${spec.cpu} CPU · ${spec.ram_gb} GB RAM`;
}

function column(node, key, dashed, mode) {
  const stats = node.stats;
  let body;
  if (mode === 'default') {
    body = [text({ fontSize: 30, fontWeight: 700, color: WHITE, lineHeight: 1.3 }, 'Live figures at compare.cardanode.com.au')];
  } else if (!stats) {
    body = [text({ fontSize: 34, fontWeight: 700, color: WHITE }, 'Waiting for data')];
  } else {
    const within = num(stats.delay && stats.delay.within1_pct, 1);
    const cpu = num(stats.cpu_cores, typeof stats.cpu_cores === 'number' && stats.cpu_cores < 0.1 ? 3 : 2);
    const rss = num(stats.rss_gb, 2);
    const row = (label, value) =>
      h('div', { display: 'flex', alignItems: 'baseline', marginTop: 6 },
        text({ fontSize: 24, color: SOFT, marginRight: 10 }, `${label}:`),
        text({ fontSize: 34, fontWeight: 700, color: WHITE }, value),
      );
    body = [
      row('Blocks within 1 s', within === null ? 'No data' : `${within}%`),
      row('Node CPU', cpu === null ? 'No data' : `${cpu} cores`),
      row('Node RAM', rss === null ? 'No data' : `${rss} GB`),
    ];
  }
  return h('div', {
    display: 'flex', flexDirection: 'column', flex: 1,
    backgroundColor: 'rgba(0, 12, 60, 0.55)',
    borderRadius: 20, padding: '22px 36px',
  },
    text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 46, color: WHITE, lineHeight: 1.1 }, node.name),
    text({ fontSize: 26, color: SOFT, marginTop: 0 }, node.software),
    lineKey(key, dashed),
    text({ fontSize: 24, color: SOFT, marginTop: 12, marginBottom: 8 }, costLine(node.spec)),
    h('div', { display: 'flex', flexDirection: 'column' }, ...body),
  );
}

/** summary: the /api/summary JSON for 7d. date: YYYY-MM-DD in UTC+10 (no daylight saving). */
export function buildCard(summary, date, mode = 'live') {
  const classic = summary.nodes.classic;
  const amaru = summary.nodes.amaru;
  return h('div', {
    display: 'flex', flexDirection: 'column', width: OG_WIDTH, height: OG_HEIGHT,
    padding: '36px 56px 30px',
    backgroundImage: 'linear-gradient(135deg, #0033AD 0%, #001a66 100%)',
    fontFamily: 'Mulish', color: WHITE,
  },
    text({ fontSize: 26, color: SOFT }, 'cardanode.com.au · ADAOZ stake pool'),
    text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 64, color: WHITE, marginTop: 2, lineHeight: 1.1 }, 'Amaru vs cardano-node'),
    text({ fontSize: 32, color: SOFT, marginTop: 6 }, 'Two ADAOZ relays, measured every 5 minutes'),
    h('div', { display: 'flex', flex: 1, marginTop: 20 },
      column(classic, CLASSIC_KEY, false, mode),
      h('div', { display: 'flex', width: 28 }),
      column(amaru, AMARU_KEY, true, mode),
    ),
    text({ fontSize: 24, color: SOFT, marginTop: 18 },
      mode === 'default'
        ? 'compare.cardanode.com.au · 7-day figures'
        : `compare.cardanode.com.au · 7-day figures · ${formatDate(date)}`),
  );
}

/** Node shapes used by the default card (no figures). */
export const DEFAULT_SUMMARY = {
  nodes: {
    classic: { name: 'Classic', software: 'cardano-node', spec: { price_usd_month: 96, cpu: 6, ram_gb: 16 }, stats: null },
    amaru: { name: 'Amaru', software: 'Amaru', spec: { price_usd_month: 24, cpu: 2, ram_gb: 4 }, stats: null },
  },
};

export const OG_FONT_FILES = [
  { name: 'Poppins', file: 'poppins-latin-700-normal.woff', weight: 700 },
  { name: 'Mulish', file: 'mulish-latin-400-normal.woff', weight: 400 },
  { name: 'Mulish', file: 'mulish-latin-700-normal.woff', weight: 700 },
];
