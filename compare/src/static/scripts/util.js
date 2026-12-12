// Small helpers shared by the page modules. All text goes in with textContent, never innerHTML.

export const NODE_ORDER = ['classic', 'amaru'];
export const SVG_NS = 'http://www.w3.org/2000/svg';
export const LOCALE = 'en-AU';

export function el(tag, attrs, children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  appendAll(node, children);
  return node;
}

export function svg(tag, attrs, children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.setAttribute('class', v);
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, String(v));
    }
  }
  appendAll(node, children);
  return node;
}

function appendAll(node, children) {
  if (children === undefined || children === null) return;
  const list = Array.isArray(children) ? children : [children];
  for (const c of list) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const nf = (min, max) => new Intl.NumberFormat(LOCALE, { minimumFractionDigits: min, maximumFractionDigits: max });
const NF = { 0: nf(0, 0), 1: nf(1, 1), 2: nf(2, 2), 3: nf(3, 3) };

export function num(v, decimals) {
  return NF[decimals].format(v);
}

const dateTime = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const dateShort = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const hourOnly = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric' });
const timeOnly = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit' });

// "12 Dec 2026, 9:40 am" (en-AU puts a comma between date and time in current engines; normalise just in case).
export function fmtDateTime(ts) {
  const parts = dateTime.formatToParts(new Date(ts * 1000));
  const get = (t) => (parts.find((p) => p.type === t) || {}).value || '';
  const hour = get('hour');
  const minute = get('minute');
  const period = (get('dayPeriod') || '').toLowerCase();
  return get('day') + ' ' + get('month') + ' ' + get('year') + ', ' + hour + ':' + minute + (period ? ' ' + period : '');
}
export const fmtDateShort = (ts) => dateShort.format(new Date(ts * 1000));
export const fmtHour = (ts) => hourOnly.format(new Date(ts * 1000)).toLowerCase();
export const fmtTime = (ts) => timeOnly.format(new Date(ts * 1000)).toLowerCase();

const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
export function fmtRelative(ts, nowSec) {
  const diff = ts - nowSec; // negative for the past
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

export function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}
