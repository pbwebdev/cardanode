// Read API: assembles summary and series from D1. Pure apart from the db calls.
import { NODE_ORDER, RANGE_SECONDS, DEFAULT_RANGE } from './config.js';
import { buildSummary, buildSeries } from './summary.js';
import * as store from './db.js';
import { parseNotes } from './notes.js';
import { NOTES } from '../notes-data.js';

// Checked once per isolate. The tests fail on any problem, so none reach a deploy.
const PARSED_NOTES = parseNotes(NOTES).notes;

export function parseRange(value) {
  if (value === null || value === undefined) return DEFAULT_RANGE;
  return Object.prototype.hasOwnProperty.call(RANGE_SECONDS, value) ? value : null;
}

function groupBy(list, key) {
  const out = {};
  for (const item of list) (out[item[key]] ||= []).push(item);
  return out;
}

async function rangeStart(db, range, nowS, meta) {
  const secs = RANGE_SECONDS[range];
  if (secs !== null) return nowS - secs;
  let first = null;
  for (const label of NODE_ORDER) {
    const m = meta[label];
    if (m && m.first_ts !== null && m.first_ts !== undefined && (first === null || m.first_ts < first)) first = m.first_ts;
  }
  return first === null ? nowS : first;
}

export async function getSummary(db, range, nowS) {
  const meta = await store.readNodeMeta(db, NODE_ORDER);
  const fromHour = Math.floor((await rangeStart(db, range, nowS, meta)) / 3600) * 3600;
  // Hourly rows, events and the reported `from` all start at the same floored hour.
  const from = fromHour;
  const data = await store.readRange(db, { from, fromHour, labels: NODE_ORDER, raw: false });
  return buildSummary({
    range, from, nowS, meta,
    hourlyByLabel: groupBy(data.hourly, 'label'),
    eventsByLabel: groupBy(data.events, 'label'),
  });
}

export async function getSeries(db, range, nowS) {
  const meta = await store.readNodeMeta(db, NODE_ORDER);
  const fromHour = Math.floor((await rangeStart(db, range, nowS, meta)) / 3600) * 3600;
  const from = fromHour;
  const data = await store.readRange(db, { from, fromHour, labels: NODE_ORDER, raw: range === '24h' });
  return buildSeries({
    range, from, nowS,
    hourlyByLabel: groupBy(data.hourly, 'label'),
    rawByLabel: data.raw,
    events: data.events,
    notes: PARSED_NOTES,
  });
}
