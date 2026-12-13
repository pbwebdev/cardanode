// Page controller: range control, data fetching, refresh, status line, events list.

import { el, clear, isNum, fmtDateTime, fmtTime, plural, NODE_ORDER } from './util.js';
import { renderCards } from './cards.js';
import { createCharts, eventText } from './charts.js';

const RANGES = ['24h', '7d', '30d', 'all'];
const REFRESH_MS = 5 * 60 * 1000;

const $ = (id) => document.getElementById(id);
const scoped = $('scoped');
const statusLine = $('status-line');
const errorBox = $('load-error');
const eventsBody = $('events-body');

let range = startRange();
let summary = null;
let series = null;
let token = 0;
let charts = null;
let timer = null;
let lastLoad = 0;

function startRange() {
  const q = new URLSearchParams(location.search).get('range');
  return RANGES.indexOf(q) >= 0 ? q : '7d';
}

function readInitial() {
  const node = $('initial-summary');
  if (!node) return null;
  try {
    const v = JSON.parse(node.textContent);
    return v && typeof v === 'object' && v.nodes ? v : null;
  } catch (e) {
    return null;
  }
}

async function getJson(path) {
  const res = await fetch(path, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

function renderStatus() {
  if (!summary) return;
  const lastTs = isNum(summary.last_ts) ? summary.last_ts : null;
  const firstTs = isNum(summary.first_ts) ? summary.first_ts : null;
  if (lastTs === null || firstTs === null) {
    statusLine.textContent = 'Waiting for the first readings.';
    return;
  }
  const secs = Math.max(0, Math.floor(Date.now() / 1000) - firstTs);
  const days = Math.floor(secs / 86400);
  let span;
  if (days >= 1) span = plural(days, 'day', 'days');
  else {
    const hours = Math.floor(secs / 3600);
    span = hours < 1 ? 'Less than an hour' : plural(hours, 'hour', 'hours');
  }
  statusLine.textContent = 'Last reading ' + fmtDateTime(lastTs) + '. ' + span + ' of data so far.';
}

// "13 Dec 2026, 8:25 am to 1:20 pm", with the date again when the end is on another day.
function noteWhen(n) {
  const start = fmtDateTime(n.start);
  if (!isNum(n.end) || n.end === n.start) return start;
  const sameDay = new Date(n.start * 1000).toDateString() === new Date(n.end * 1000).toDateString();
  return start + ' to ' + (sameDay ? fmtTime(n.end) : fmtDateTime(n.end));
}

function noteItem(n) {
  const head = el('p', { class: 'note-head' });
  head.appendChild(el('span', { class: 'note-when', text: noteWhen(n) + ': ' }));
  head.appendChild(el('strong', { text: n.heading }));
  const li = el('li', { class: 'event-note' });
  li.appendChild(head);
  li.appendChild(el('p', { class: 'note-body', text: n.body }));
  return li;
}

function renderEvents() {
  clear(eventsBody);
  const events = (series && series.events) || [];
  const notes = ((series && series.notes) || []).filter((n) => isNum(n.start) && typeof n.heading === 'string');
  if (!events.length && !notes.length) {
    eventsBody.appendChild(el('p', { class: 'note', text: 'None in this range.' }));
    return;
  }
  const names = {};
  for (const id of NODE_ORDER) {
    const n = summary && summary.nodes && summary.nodes[id];
    names[id] = (n && n.name) || id;
  }
  // Events and notes in one list, newest first. A note sorts by its start.
  const items = [];
  for (const ev of events) {
    const label = typeof ev.note === 'string' && ev.note ? ', ' + ev.note : '';
    items.push({ ts: ev.ts, node: el('li', { text: fmtDateTime(ev.ts) + ': ' + eventText(ev, names) + label }) });
  }
  for (const n of notes) items.push({ ts: n.start, node: noteItem(n) });
  items.sort((a, b) => b.ts - a.ts);
  const list = el('ul', { class: 'event-list' });
  for (const it of items) list.appendChild(it.node);
  eventsBody.appendChild(list);
}

function renderAll() {
  if (summary) {
    renderCards($('cards'), summary);
    renderStatus();
  }
  if (summary && series) {
    if (!charts) charts = createCharts($('chart-grid'));
    charts.update(summary, series, range);
    renderEvents();
  }
}

function setLoading(on) {
  scoped.classList.toggle('is-loading', on);
  scoped.setAttribute('aria-busy', on ? 'true' : 'false');
}

async function load(opts) {
  const o = opts || {};
  const mine = ++token;
  setLoading(true);
  try {
    const sPromise = o.useInitial && summary ? Promise.resolve(summary) : getJson('/api/summary?range=' + range);
    const [s, t] = await Promise.all([sPromise, getJson('/api/series?range=' + range)]);
    if (mine !== token) return;
    summary = s;
    series = t;
    errorBox.hidden = true;
    lastLoad = Date.now();
    renderAll();
  } catch (e) {
    if (mine !== token) return;
    errorBox.hidden = false;
  } finally {
    if (mine === token) setLoading(false);
  }
}

function setRange(next) {
  if (next === range) return;
  range = next;
  const url = new URL(location.href);
  url.searchParams.set('range', range);
  history.replaceState(null, '', url);
  load();
}

function schedule() {
  clearInterval(timer);
  timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
}

function init() {
  const radio = $('range-' + range);
  if (radio) radio.checked = true;
  for (const r of RANGES) {
    const input = $('range-' + r);
    if (input) input.addEventListener('change', () => { if (input.checked) setRange(r); });
  }
  $('retry-btn').addEventListener('click', () => load());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLoad > 60000) load();
  });
  const yearEl = $('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  // Cards come from the injected summary when the Worker put one in for this range.
  const initial = readInitial();
  if (initial && initial.range === range) {
    summary = initial;
    renderCards($('cards'), summary);
    renderStatus();
    load({ useInitial: true });
  } else {
    load();
  }
  schedule();
}

init();
