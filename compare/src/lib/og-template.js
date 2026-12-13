/*
  Social card layout shared by the Worker (og.js) and the build script that
  makes the static fallback (scripts/build-og-default.mjs).
  Pure functions: they return satori element trees (plain objects, no JSX).

  Input is the card figures from lib/card.js. mode 'live' shows the figures,
  mode 'default' shows the cost and server plans only.

  The hook is the monthly cost: one bar tile per US$24, so the gap reads at a
  glance, even small in a feed. Below each bar sit the server plan and what
  the node used. Figures only: no verdicts, because block timing is measured
  differently on each node.
*/

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

// Bump when the design changes, so caches and social sites fetch the new card.
export const OG_DESIGN = 3;

// Series colours from the site palette (dark mode). Used for shapes only,
// never for text.
const KEY = { classic: '#338ced', amaru: '#e76624' };

const WHITE = '#ffffff';
const SOFT = '#c6d2f2';
const FAINT = '#93a5d4';
const RULE = 'rgba(198, 210, 242, 0.16)';
const BG = 'linear-gradient(145deg, #0d2160 0%, #081540 50%, #050d2b 100%)';

// Same drawing as src/static/favicon.svg.
const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
  '<stop offset="0%" stop-color="#0693e3"/><stop offset="100%" stop-color="#0479b6"/></linearGradient></defs>' +
  '<rect width="64" height="64" rx="14" fill="url(#bg)"/><g fill="#ffffff">' +
  '<circle cx="50.5" cy="10.5" r="1.5" opacity="0.85"/><circle cx="42.5" cy="16" r="1.7" opacity="0.95"/>' +
  '<circle cx="58" cy="16.5" r="1.2" opacity="0.75"/><circle cx="51" cy="22" r="1.0" opacity="0.7"/>' +
  '<circle cx="50.5" cy="28.5" r="2.0" opacity="1"/></g><g fill="#ffffff">' +
  '<path fill-rule="evenodd" d="M 32 14 L 18 52 L 24.5 52 L 28 42 L 36 42 L 39.5 52 L 46 52 Z M 30 36 L 34 36 L 32 30 Z"/>' +
  '<rect x="22.5" y="44" width="19" height="3" rx="0.5"/></g></svg>';
const LOGO_SRC = 'data:image/svg+xml;base64,' + btoa(LOGO_SVG);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Rows in this order, to match the headline "US$24 vs US$96".
const ROW_ORDER = ['amaru', 'classic'];

function h(type, style, ...children) {
  const kids = children.flat().filter((c) => c !== null && c !== undefined && c !== false);
  const props = { style };
  if (kids.length) props.children = kids.length === 1 ? kids[0] : kids;
  return { type, props };
}

const text = (style, str) => h('div', { display: 'flex', flexShrink: 0, ...style }, String(str));

export function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function fmtGb(v) {
  if (!isNum(v)) return 'No data';
  return v < 1 ? `${v.toFixed(2)} GB` : `${v.toFixed(1)} GB`;
}

export function fmtCores(v) {
  if (!isNum(v)) return 'No data';
  return `${v < 0.1 ? v.toFixed(3) : v.toFixed(2)} cores`;
}

export function fmtPct(v) {
  return isNum(v) ? `${v.toFixed(1)}%` : 'No data';
}

// Unix seconds to "since 14 Dec, 5 pm AEST" (UTC+10, like the card's date).
export function fmtSince(ts) {
  if (!isNum(ts)) return '';
  const d = new Date((ts + 10 * 3600) * 1000);
  const hr = d.getUTCHours();
  const mins = d.getUTCMinutes();
  const h12 = hr % 12 === 0 ? 12 : hr % 12;
  const time = mins ? `${h12}:${String(mins).padStart(2, '0')}` : `${h12}`;
  return `since ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${time} ${hr < 12 ? 'am' : 'pm'} AEST`;
}

const label = (str) => text({ fontSize: 16, fontWeight: 700, letterSpacing: 2.2, color: FAINT }, str);

function keyShape(node) {
  return h('div', {
    display: 'flex', width: 18, height: 18, marginRight: 14, marginTop: 8, flexShrink: 0,
    backgroundColor: KEY[node] || SOFT, borderRadius: node === 'classic' ? 9 : 3,
  });
}

const TILE = 112;
const TILE_GAP = 8;
const TILE_H = 32;

// One tile per unit (the lowest price) when every price is a whole number of
// units, with faint empty tiles up to the highest price. Otherwise a single
// bar in proportion.
function costBar(node, price, unit, maxPrice) {
  const color = KEY[node] || SOFT;
  const whole = unit > 0 && price % unit === 0 && maxPrice % unit === 0;
  const slots = whole ? maxPrice / unit : 4;
  const full = slots * TILE + (slots - 1) * TILE_GAP;
  if (!whole) {
    const w = Math.max(24, Math.round((price / maxPrice) * full));
    return h('div', { display: 'flex', width: full, flexShrink: 0 },
      h('div', { display: 'flex', width: w, height: TILE_H, borderRadius: 6, backgroundColor: color }));
  }
  const filled = price / unit;
  const tiles = [];
  for (let i = 0; i < slots; i++) {
    const on = i < filled;
    tiles.push(h('div', {
      display: 'flex', width: TILE, height: TILE_H, borderRadius: 6, flexShrink: 0,
      marginRight: i < slots - 1 ? TILE_GAP : 0,
      backgroundColor: on ? color : 'rgba(198, 210, 242, 0.05)',
      borderWidth: on ? 0 : 2, borderStyle: 'solid', borderColor: 'rgba(198, 210, 242, 0.22)',
    }));
  }
  return h('div', { display: 'flex', width: full, flexShrink: 0 }, tiles);
}

function cell(width, name, value, note) {
  return h('div', { display: 'flex', flexDirection: 'column', width, flexShrink: 0 },
    label(name),
    text({ fontSize: 28, fontWeight: 700, color: WHITE, marginTop: 2 }, value),
    note ? text({ fontSize: 15, color: SOFT, marginTop: 0 }, note) : null,
  );
}

function row(id, n, unit, maxPrice, mode, first) {
  const spec = n.spec || {};
  const price = spec.price_usd_month;
  const title = n.software || n.name;
  const plan = `${spec.cpu} CPU · ${spec.ram_gb} GB RAM · ${spec.disk_gb} GB disk`;
  const cells = [];
  if (mode !== 'default') {
    // A shorter window (after a ledger change) is named under the figure.
    const since = isNum(n.usage_from) ? fmtSince(n.usage_from) : null;
    cells.push(
      cell(220, 'NODE RAM', fmtGb(n.rss_gb), since),
      cell(250, 'NODE CPU', fmtCores(n.cpu_cores), since),
      cell(290, 'BLOCKS WITHIN 1 S', fmtPct(n.within1_pct), since ? 'last 7 days' : null),
    );
    if (n.ledger) cells.push(cell(260, 'LEDGER', n.ledger));
  }

  return h('div', {
    display: 'flex', flexDirection: 'column',
    paddingTop: first ? 0 : 13, marginTop: first ? 0 : 13,
    borderTopWidth: first ? 0 : 1, borderTopStyle: 'solid', borderTopColor: RULE,
  },
    h('div', { display: 'flex', alignItems: 'flex-start' },
      // name
      h('div', { display: 'flex', width: 300, flexShrink: 0 },
        keyShape(id),
        h('div', { display: 'flex', flexDirection: 'column' },
          text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 32, color: WHITE, lineHeight: 1.05 }, title),
          text({ fontSize: 16, color: FAINT, marginTop: 5 }, n.version ? `version ${n.version}` : ' '),
        ),
      ),
      // cost tiles with the server plan under them
      isNum(price)
        ? h('div', { display: 'flex', flexDirection: 'column', flexShrink: 0 },
          costBar(id, price, unit, maxPrice),
          text({ fontSize: 20, color: SOFT, marginTop: 8 }, plan))
        : null,
      isNum(price)
        ? h('div', { display: 'flex', alignItems: 'baseline', marginLeft: 22, marginTop: -4 },
          text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 34, color: WHITE, lineHeight: 1.1 }, `US$${price}`),
          text({ fontSize: 18, color: SOFT, marginLeft: 6 }, 'a month'))
        : null,
    ),
    cells.length ? h('div', { display: 'flex', marginTop: 12, paddingLeft: 32 }, cells) : null,
  );
}

/**
 * card: figures from cardFigures() (or DEFAULT_CARD).
 * date: YYYY-MM-DD in UTC+10 (no daylight saving), shown as the end of the range.
 */
export function buildCard(card, date, mode = 'live') {
  const nodes = card.nodes;
  const prices = ROW_ORDER.map((id) => nodes[id] && nodes[id].spec && nodes[id].spec.price_usd_month).filter(isNum);
  const unit = prices.length ? Math.min(...prices) : 1;
  const maxPrice = prices.length ? Math.max(...prices) : 1;
  const priceOf = (id) => (nodes[id] && nodes[id].spec ? nodes[id].spec.price_usd_month : null);
  const when = mode === 'default' || !formatDate(date)
    ? 'LIVE, UPDATED EVERY 5 MINUTES'
    : `LAST 7 DAYS TO ${formatDate(date).toUpperCase()}`;

  return h('div', {
    display: 'flex', flexDirection: 'column', width: OG_WIDTH, height: OG_HEIGHT,
    padding: '32px 60px 28px', backgroundImage: BG, fontFamily: 'Mulish', color: WHITE,
  },
    // brand and range
    h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
      h('div', { display: 'flex', alignItems: 'center' },
        { type: 'img', props: { src: LOGO_SRC, width: 44, height: 44, style: { marginRight: 14 } } },
        text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 24, color: WHITE }, 'ADAOZ'),
        text({ fontSize: 22, color: SOFT, marginLeft: 10 }, 'Cardano stake pool'),
      ),
      text({ fontSize: 17, fontWeight: 700, letterSpacing: 2.2, color: SOFT }, when),
    ),
    // headline
    text({ fontSize: 18, fontWeight: 700, letterSpacing: 2.6, color: SOFT, marginTop: 22 },
      'AMARU VS CARDANO-NODE · TWO ADAOZ MAINNET RELAYS'),
    h('div', { display: 'flex', alignItems: 'baseline', marginTop: 0 },
      text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 78, color: WHITE, lineHeight: 1.08 }, `US$${priceOf('amaru')}`),
      text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 46, color: FAINT, margin: '0 20px' }, 'vs'),
      text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 78, color: WHITE, lineHeight: 1.08 }, `US$${priceOf('classic')}`),
      text({ fontSize: 32, color: SOFT, marginLeft: 20 }, 'a month for the same relay job'),
    ),
    // relays
    h('div', { display: 'flex', flexDirection: 'column', marginTop: 16 },
      ROW_ORDER.filter((id) => nodes[id]).map((id, i) => row(id, nodes[id], unit, maxPrice, mode, i === 0)),
    ),
    // footer
    h('div', { display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 'auto' },
      text({ fontFamily: 'Poppins', fontWeight: 700, fontSize: 26, color: WHITE }, 'compare.cardanode.com.au'),
      mode === 'default'
        ? h('div', { display: 'flex', flexDirection: 'column', alignItems: 'flex-end' },
          text({ fontSize: 17, color: SOFT }, 'Live node RAM, CPU and block timing,'),
          text({ fontSize: 17, color: SOFT, marginTop: 2 }, 'measured every 5 minutes'),
        )
        : h('div', { display: 'flex', flexDirection: 'column', alignItems: 'flex-end' },
          text({ fontSize: 15, color: FAINT }, 'Node RAM and CPU: median of hourly readings'),
          text({ fontSize: 15, color: FAINT, marginTop: 2 }, 'Blocks within 1 s: timed differently on each node'),
        ),
    ),
  );
}

/** Node shapes for the default card (no figures). */
export const DEFAULT_CARD = {
  nodes: {
    classic: { name: 'Classic', software: 'cardano-node', version: null, spec: { price_usd_month: 96, cpu: 6, ram_gb: 16, disk_gb: 320 }, ledger: null },
    amaru: { name: 'Amaru', software: 'Amaru', version: null, spec: { price_usd_month: 24, cpu: 2, ram_gb: 4, disk_gb: 80 }, ledger: null },
  },
};

export const OG_FONT_FILES = [
  { name: 'Poppins', file: 'poppins-latin-700-normal.woff', weight: 700 },
  { name: 'Mulish', file: 'mulish-latin-400-normal.woff', weight: 400 },
  { name: 'Mulish', file: 'mulish-latin-700-normal.woff', weight: 700 },
];
