// All D1 calls. Every write binds a JSON array and expands it with json_each,
// because D1 allows at most 100 bound parameters per query.
import { SAMPLE_COLUMNS } from './validate.js';
import { HOURLY_COLUMNS } from './rollup.js';
import { MIN_INTERVAL_S } from './config.js';

const jx = (col) => `json_extract(value,'$.${col}')`;

const INSERT_SAMPLES_SQL =
  `INSERT INTO samples (label, ${SAMPLE_COLUMNS.join(', ')}, received_at) ` +
  `SELECT ?1, ${SAMPLE_COLUMNS.map(jx).join(', ')}, ?3 FROM json_each(?2) WHERE 1 ` +
  `ON CONFLICT(label, ts) DO NOTHING`;

const HOURLY_UPDATES = HOURLY_COLUMNS.filter((c) => c !== 'hour').map((c) => `${c}=excluded.${c}`).join(', ');
const UPSERT_HOURLY_SQL =
  `INSERT INTO hourly (label, ${HOURLY_COLUMNS.join(', ')}) ` +
  `SELECT ?1, ${HOURLY_COLUMNS.map(jx).join(', ')} FROM json_each(?2) WHERE 1 ` +
  `ON CONFLICT(label, hour) DO UPDATE SET ${HOURLY_UPDATES}`;

const INSERT_EVENTS_SQL =
  `INSERT OR IGNORE INTO events (label, ts, kind, version) ` +
  `SELECT ?1, ${jx('ts')}, ${jx('kind')}, ${jx('version')} FROM json_each(?2) WHERE 1`;

export const HOURLY_RANGE_SQL = 'SELECT * FROM hourly WHERE label=?1 AND hour>=?2 ORDER BY hour';
export const EVENTS_RANGE_SQL = 'SELECT label, ts, kind, version FROM events WHERE label=?1 AND ts>=?2 ORDER BY ts';
export const RAW_RANGE_SQL = 'SELECT * FROM samples WHERE label=?1 AND ts>=?2 AND (interval_s IS NULL OR interval_s>=?3) ORDER BY ts';

// Returns how many rows were newly inserted.
export async function insertSamples(db, label, samples, receivedAt) {
  const res = await db.prepare(INSERT_SAMPLES_SQL).bind(label, JSON.stringify(samples), receivedAt).run();
  return res.meta.changes;
}

// Counted samples (manual runs excluded) of one label in [start, end), ts order.
export async function readCountedSamples(db, label, start, end) {
  const res = await db
    .prepare(
      `SELECT * FROM samples WHERE label=?1 AND ts>=?2 AND ts<?3 ` +
      `AND (interval_s IS NULL OR interval_s>=?4) ORDER BY ts`,
    )
    .bind(label, start, end, MIN_INTERVAL_S)
    .all();
  return res.results;
}

export async function upsertHourly(db, label, rows) {
  if (rows.length === 0) return;
  await db.prepare(UPSERT_HOURLY_SQL).bind(label, JSON.stringify(rows)).run();
}

// Last known uptime_s and version strictly before ts (either may be null).
export async function readEventContext(db, label, ts) {
  const row = await db
    .prepare(
      `SELECT ` +
      `(SELECT uptime_s FROM samples WHERE label=?1 AND ts<?2 AND uptime_s IS NOT NULL ORDER BY ts DESC LIMIT 1) AS uptime_s, ` +
      `(SELECT version FROM samples WHERE label=?1 AND ts<?2 AND version IS NOT NULL ORDER BY ts DESC LIMIT 1) AS version`,
    )
    .bind(label, ts)
    .first();
  return row || { uptime_s: null, version: null };
}

// Every sample (manual runs included) in [start, end], ts order, event fields only.
export async function readEventWindow(db, label, start, end) {
  const res = await db
    .prepare(`SELECT ts, uptime_s, version FROM samples WHERE label=?1 AND ts>=?2 AND ts<=?3 ORDER BY ts`)
    .bind(label, start, end)
    .all();
  return res.results;
}

export async function insertEvents(db, label, events) {
  if (events.length === 0) return;
  await db.prepare(INSERT_EVENTS_SQL).bind(label, JSON.stringify(events)).run();
}

// All-time facts per label: first and last ts (null when no samples) and latest version.
// Each is one index lookup, so no rows are counted.
export async function readNodeMeta(db, labels) {
  const stmts = [];
  for (const label of labels) {
    stmts.push(db.prepare(
      `SELECT (SELECT ts FROM samples WHERE label=?1 ORDER BY ts LIMIT 1) AS first_ts, ` +
      `(SELECT ts FROM samples WHERE label=?1 ORDER BY ts DESC LIMIT 1) AS last_ts, ` +
      `(SELECT version FROM samples WHERE label=?1 AND version IS NOT NULL ORDER BY ts DESC LIMIT 1) AS version`,
    ).bind(label));
  }
  const out = await db.batch(stmts);
  const meta = {};
  labels.forEach((label, i) => {
    const m = out[i].results[0] || { first_ts: null, last_ts: null, version: null };
    meta[label] = { first_ts: m.first_ts, last_ts: m.last_ts, version: m.version };
  });
  return meta;
}

// Hourly rows, events and optionally raw counted samples, one round trip.
// Every query starts with the label, so each one is a primary key range search.
export async function readRange(db, { from, fromHour, labels, raw }) {
  const stmts = [];
  for (const label of labels) {
    stmts.push(db.prepare(HOURLY_RANGE_SQL).bind(label, fromHour));
    stmts.push(db.prepare(EVENTS_RANGE_SQL).bind(label, from));
    if (raw) stmts.push(db.prepare(RAW_RANGE_SQL).bind(label, from, MIN_INTERVAL_S));
  }
  const out = await db.batch(stmts);
  const per = raw ? 3 : 2;
  const hourly = [];
  const events = [];
  const rawByLabel = {};
  labels.forEach((label, i) => {
    hourly.push(...out[i * per].results);
    events.push(...out[i * per + 1].results);
    if (raw) rawByLabel[label] = out[i * per + 2].results;
  });
  events.sort((x, y) => x.ts - y.ts);
  return { hourly, events, raw: rawByLabel };
}
