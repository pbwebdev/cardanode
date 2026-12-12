// Ingest pipeline after auth and body parsing: validate, insert, roll up, events.
import { validateBatch } from './validate.js';
import { computeHourly, hourWindow } from './rollup.js';
import { detectEvents } from './events.js';
import * as store from './db.js';

// samples: raw array already size-checked. Returns { accepted, duplicates, skipped }.
export async function processIngest(db, label, samples, nowS) {
  const { valid, skipped } = validateBatch(samples, label, nowS);
  if (valid.length === 0) return { accepted: 0, duplicates: 0, skipped };

  const accepted = await store.insertSamples(db, label, valid, nowS);

  // Always recompute the touched window, even for pure duplicates, so a retry
  // after a half-finished earlier attempt repairs the rollups and events.
  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const s of valid) {
    if (s.ts < minTs) minTs = s.ts;
    if (s.ts > maxTs) maxTs = s.ts;
  }
  const win = hourWindow(minTs, maxTs);
  const counted = await store.readCountedSamples(db, label, win.start, win.end);
  await store.upsertHourly(db, label, computeHourly(label, counted));

  const ctx = await store.readEventContext(db, label, minTs);
  const windowSamples = await store.readEventWindow(db, label, minTs, maxTs);
  await store.insertEvents(db, label, detectEvents(label, ctx, windowSamples));

  return { accepted, duplicates: valid.length - accepted, skipped };
}
