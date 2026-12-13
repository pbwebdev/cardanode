// Notes for the "Restarts and upgrades" list. Pure.
// The note data and its field list are in src/notes-data.js.
import { NODE_ORDER } from './config.js';

const KINDS = ['restart', 'upgrade'];
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/;
const MAX_HEADING = 120;
const MAX_BODY = 1500;
const MAX_LABEL = 120;

function toSec(value) {
  if (typeof value !== 'string' || !ISO_UTC.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

// One raw note to { note, problems }. note is null when anything is wrong.
export function checkNote(raw, index) {
  const where = 'note ' + index;
  const problems = [];
  if (!raw || typeof raw !== 'object') return { note: null, problems: [where + ': not an object'] };
  const start = toSec(raw.start);
  if (start === null) problems.push(where + ': start must be an ISO UTC time ending in Z');
  let end = null;
  if (raw.end !== null && raw.end !== undefined) {
    end = toSec(raw.end);
    if (end === null) problems.push(where + ': end must be an ISO UTC time ending in Z, or null');
    else if (start !== null && end < start) problems.push(where + ': end is before start');
  }
  if (!isText(raw.heading, MAX_HEADING)) problems.push(where + ': heading must be text, up to ' + MAX_HEADING + ' characters');
  if (!isText(raw.body, MAX_BODY)) problems.push(where + ': body must be text, up to ' + MAX_BODY + ' characters');
  const labels = [];
  if (raw.events !== undefined && raw.events !== null) {
    if (!Array.isArray(raw.events)) problems.push(where + ': events must be a list');
    else {
      raw.events.forEach((e, i) => {
        const w = where + ' event ' + i;
        if (!e || typeof e !== 'object') { problems.push(w + ': not an object'); return; }
        const from = toSec(e.from);
        const to = toSec(e.to);
        if (NODE_ORDER.indexOf(e.node) === -1) problems.push(w + ': node must be one of ' + NODE_ORDER.join(', '));
        if (KINDS.indexOf(e.kind) === -1) problems.push(w + ': kind must be restart or upgrade');
        if (from === null || to === null) problems.push(w + ': from and to must be ISO UTC times ending in Z');
        else if (to < from) problems.push(w + ': to is before from');
        if (!isText(e.label, MAX_LABEL)) problems.push(w + ': label must be text, up to ' + MAX_LABEL + ' characters');
        labels.push({ node: e.node, kind: e.kind, from, to, label: typeof e.label === 'string' ? e.label.trim() : '' });
      });
    }
  }
  if (problems.length) return { note: null, problems };
  return { note: { start, end, heading: raw.heading.trim(), body: raw.body.trim(), labels }, problems };
}

// The raw list to valid notes sorted by start, plus every problem found.
// A note with any problem is left out rather than shown half right.
export function parseNotes(list) {
  const notes = [];
  const problems = [];
  if (!Array.isArray(list)) return { notes, problems: ['notes must be a list'] };
  list.forEach((raw, i) => {
    const r = checkNote(raw, i);
    if (r.note) notes.push(r.note);
    problems.push(...r.problems);
  });
  notes.sort((a, b) => a.start - b.start);
  return { notes, problems };
}

// Notes whose time span overlaps [from, to], in the shape the API returns.
export function notesInRange(notes, from, to) {
  return notes
    .filter((n) => n.start <= to && (n.end === null ? n.start : n.end) >= from)
    .map((n) => ({ start: n.start, end: n.end, heading: n.heading, body: n.body }));
}

// The label a note gives to one event, or null.
export function eventLabel(ev, notes) {
  for (const n of notes) {
    for (const l of n.labels) {
      if (l.node === ev.label && l.kind === ev.kind && ev.ts >= l.from && ev.ts <= l.to) return l.label;
    }
  }
  return null;
}
