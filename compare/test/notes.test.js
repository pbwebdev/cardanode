import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNotes, checkNote, notesInRange, eventLabel } from '../src/lib/notes.js';
import { buildSeries } from '../src/lib/summary.js';
import { NOTES } from '../src/notes-data.js';

const sec = (iso) => Date.parse(iso) / 1000;

const good = {
  start: '2026-12-12T22:25:42Z',
  end: '2026-12-13T03:20:00Z',
  heading: 'A heading',
  body: 'A body.',
  events: [{ node: 'classic', kind: 'restart', from: '2026-12-12T22:25:42Z', to: '2026-12-12T22:45:00Z', label: 'a label' }],
};

test('the shipped notes are all valid', () => {
  const { notes, problems } = parseNotes(NOTES);
  assert.deepEqual(problems, []);
  assert.equal(notes.length, NOTES.length);
});

test('the shipped notes follow the writing rules', () => {
  const texts = [];
  for (const n of NOTES) {
    texts.push(n.heading, n.body);
    for (const e of n.events || []) texts.push(e.label);
  }
  for (const t of texts) {
    assert.ok(!/[–—]/.test(t), 'no en or em dashes: ' + t);
    assert.ok(!/\s-\s/.test(t), 'no hyphen used as a dash: ' + t);
    assert.ok(!/\b\d{1,3}(\.\d{1,3}){3}\b/.test(t), 'no IP addresses: ' + t);
    assert.ok(!/\b(prevent|prevents|guarantee|guarantees|ensures|eliminates|will never)\b/i.test(t), 'no absolute claim words: ' + t);
    assert.ok(!/\bswap\b/i.test(t), 'no mention of swap (Peter, 13 Dec 2026): ' + t);
  }
});

test('a valid note is normalised to Unix seconds', () => {
  const { note, problems } = checkNote(good, 0);
  assert.deepEqual(problems, []);
  assert.equal(note.start, sec('2026-12-12T22:25:42Z'));
  assert.equal(note.end, sec('2026-12-13T03:20:00Z'));
  assert.deepEqual(note.labels, [{ node: 'classic', kind: 'restart', from: sec('2026-12-12T22:25:42Z'), to: sec('2026-12-12T22:45:00Z'), label: 'a label' }]);
  assert.equal(checkNote({ ...good, end: null, events: undefined }, 0).note.end, null);
});

test('bad notes are reported and left out', () => {
  const bad = [
    { ...good, start: '2026-12-12 22:25' },
    { ...good, start: '2026-12-12T22:25:42+10:00' },
    { ...good, end: '2026-12-12T20:00:00Z' },
    { ...good, heading: '  ' },
    { ...good, body: 42 },
    { ...good, events: 'nope' },
    { ...good, events: [{ ...good.events[0], node: 'sydney' }] },
    { ...good, events: [{ ...good.events[0], kind: 'reboot' }] },
    { ...good, events: [{ ...good.events[0], to: '2026-12-12T22:00:00Z' }] },
    { ...good, events: [{ ...good.events[0], label: '' }] },
    null,
  ];
  for (const b of bad) {
    const r = checkNote(b, 0);
    assert.equal(r.note, null, JSON.stringify(b));
    assert.ok(r.problems.length > 0);
  }
  const r = parseNotes([good, bad[0]]);
  assert.equal(r.notes.length, 1);
  assert.equal(r.problems.length, 1);
  assert.deepEqual(parseNotes('x'), { notes: [], problems: ['notes must be a list'] });
});

test('notes in range: any overlap counts, single moments too', () => {
  const { notes } = parseNotes([good, { ...good, end: null, start: '2026-12-01T00:00:00Z', heading: 'Moment', events: [] }]);
  const s = sec(good.start);
  const e = sec(good.end);
  assert.equal(notesInRange(notes, e + 1, e + 100).length, 0);
  assert.equal(notesInRange(notes, s - 100, s - 1).length, 0);
  assert.deepEqual(notesInRange(notes, e, e + 100), [{ start: s, end: e, heading: 'A heading', body: 'A body.' }]);
  assert.equal(notesInRange(notes, s + 60, e - 60).length, 1);
  assert.equal(notesInRange(notes, sec('2026-12-01T00:00:00Z'), sec('2026-12-01T00:00:00Z')).length, 1);
  assert.equal(notesInRange(notes, 0, sec('2026-12-31T00:00:00Z')).length, 2);
  // sorted by start
  assert.equal(notesInRange(notes, 0, sec('2026-12-31T00:00:00Z'))[0].heading, 'Moment');
});

test('event labels match node, kind and window', () => {
  const { notes } = parseNotes([good]);
  const ts = sec('2026-12-12T22:30:04Z');
  assert.equal(eventLabel({ label: 'classic', kind: 'restart', ts }, notes), 'a label');
  assert.equal(eventLabel({ label: 'amaru', kind: 'restart', ts }, notes), null);
  assert.equal(eventLabel({ label: 'classic', kind: 'upgrade', ts }, notes), null);
  assert.equal(eventLabel({ label: 'classic', kind: 'restart', ts: sec('2026-12-12T22:45:01Z') }, notes), null);
  assert.equal(eventLabel({ label: 'classic', kind: 'restart', ts: sec('2026-12-12T22:45:00Z') }, notes), 'a label');
});

test('series carries the notes in range and the event labels', () => {
  const { notes } = parseNotes(NOTES);
  const events = [
    { label: 'classic', ts: sec('2026-12-12T22:30:04Z'), kind: 'restart', version: null },
    { label: 'classic', ts: sec('2026-12-13T00:30:00Z'), kind: 'restart', version: null },
    { label: 'amaru', ts: sec('2026-12-12T12:20:00Z'), kind: 'restart', version: null },
  ];
  const nowS = sec('2026-12-13T10:00:00Z');
  const s = buildSeries({ range: '7d', from: nowS - 7 * 86400, nowS, hourlyByLabel: {}, rawByLabel: {}, events, notes });
  assert.deepEqual(s.events.map((e) => e.note), ['out of memory (see note)', 'server rebooted during the resync', undefined]);
  assert.ok(!('note' in s.events[2]));
  assert.equal(s.notes.length, 1);
  assert.equal(s.notes[0].heading, 'Classic out of sync for about 5 hours');
  assert.equal(s.notes[0].start, sec('2026-12-12T22:25:42Z'));
  // a 24h range that starts after the note ends leaves it out
  const later = sec('2027-01-15T00:00:00Z');
  const s2 = buildSeries({ range: '24h', from: later - 86400, nowS: later, hourlyByLabel: {}, rawByLabel: {}, events: [], notes });
  assert.deepEqual(s2.notes, []);
  // without notes the series still has an empty list
  assert.deepEqual(buildSeries({ range: '7d', from: 0, nowS, hourlyByLabel: {}, rawByLabel: {}, events: [] }).notes, []);
});
