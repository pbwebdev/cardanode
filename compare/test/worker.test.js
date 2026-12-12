// Ingest and read API through the real Worker fetch handler, on an in-memory SQLite D1 look-alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDb } from './helpers/d1shim.js';
import { amaru, classic } from './helpers/make.js';
import worker from '../src/worker.js';

const AT = 'test-amaru-token-0000000000';
const CT = 'test-classic-token-000000000';
const nowS = () => Math.floor(Date.now() / 1000);
const base = Math.floor(nowS() / 3600) * 3600 - 6 * 3600;

function env() {
  return { DB: makeDb(), INGEST_TOKEN_AMARU: AT, INGEST_TOKEN_CLASSIC: CT, PROD_HOST: 'compare.cardanode.com.au' };
}
const ctx = { waitUntil() {} };
const post = (e, token, body, extra = {}) =>
  worker.fetch(new Request('https://x.test/api/ingest', {
    method: 'POST',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', ...extra },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), e, ctx);
const get = (e, path) => worker.fetch(new Request('https://x.test' + path), e, ctx);

test('auth: missing, wrong and unset tokens are 401', async () => {
  const e = env();
  assert.equal((await post(e, null, { samples: [] })).status, 401);
  assert.equal((await post(e, 'nope', { samples: [] })).status, 401);
  assert.equal((await post({ ...e, INGEST_TOKEN_CLASSIC: undefined }, CT, { samples: [] })).status, 401);
  assert.equal((await post({ ...e, INGEST_TOKEN_AMARU: '' }, '', { samples: [] })).status, 401);
  const res = await post(e, 'nope', { samples: [] });
  assert.deepEqual(await res.json(), { error: 'unauthorized' });
});

test('method and status codes', async () => {
  const e = env();
  assert.equal((await get(e, '/api/ingest')).status, 405);
  assert.equal((await post(e, AT, 'not json')).status, 400);
  assert.equal((await post(e, AT, '[1,2]')).status, 400);
  assert.equal((await post(e, AT, { samples: 'x' })).status, 400);
  assert.equal((await post(e, AT, { samples: Array.from({ length: 501 }, () => ({})) })).status, 413);
  assert.equal((await post(e, AT, 'x'.repeat(1024 * 1024 + 1))).status, 413);
  assert.equal((await post(e, AT, { samples: [amaru(base)], pad: 'x'.repeat(1100000) })).status, 413);
  const empty = await post(e, AT, { samples: [] });
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { ok: true, accepted: 0, duplicates: 0, skipped: 0 });
  const mis = await post(e, AT, { samples: [amaru(base), classic(base + 300)] });
  assert.equal(mis.status, 422);
  assert.deepEqual(await mis.json(), { error: 'label_mismatch' });
});

test('ingest is idempotent, skips bad samples, and stores nothing from rejected batches', async () => {
  const e = env();
  const batch = [amaru(base + 100), amaru(base + 400), { ts: 1 }, amaru(base + 700)];
  const r1 = await (await post(e, AT, { samples: batch })).json();
  assert.deepEqual(r1, { ok: true, accepted: 3, duplicates: 0, skipped: 1 });
  const r2 = await (await post(e, AT, { samples: batch })).json();
  assert.deepEqual(r2, { ok: true, accepted: 0, duplicates: 3, skipped: 1 });
  const n = e.DB.raw.prepare('SELECT COUNT(*) AS n FROM samples').get().n;
  assert.equal(n, 3);
  const row = e.DB.raw.prepare('SELECT * FROM samples ORDER BY ts LIMIT 1').get();
  assert.equal(row.delay_source, 'amaru-adopt');
  assert.ok(!('cores' in row) && !('cpu_pct_machine' in row) && !('disk_total_gb' in row));
});

test('rollups and events after ingest, across batch boundaries', async () => {
  const e = env();
  await post(e, CT, { samples: [classic(base + 100, { uptime_s: 9000 }), classic(base + 400, { uptime_s: 9300 })] });
  // second batch: uptime drops (restart) and version changes (upgrade)
  await post(e, CT, { samples: [classic(base + 700, { uptime_s: 20, version: '10.6.0' })] });
  const ev = e.DB.raw.prepare('SELECT label, ts, kind, version FROM events ORDER BY kind').all().map((x) => ({ ...x }));
  assert.deepEqual(ev, [
    { label: 'classic', ts: base + 700, kind: 'restart', version: null },
    { label: 'classic', ts: base + 700, kind: 'upgrade', version: '10.6.0' },
  ]);
  const h = e.DB.raw.prepare('SELECT * FROM hourly WHERE label=? ORDER BY hour').all('classic');
  assert.equal(h.length, 1);
  assert.equal(h[0].n, 3);
  assert.equal(h[0].lat_w, 2); // the restarted sample is left out of block delay
  // resend the first batch: events and rollup unchanged
  await post(e, CT, { samples: [classic(base + 100), classic(base + 400)] });
  assert.equal(e.DB.raw.prepare('SELECT COUNT(*) AS n FROM events').get().n, 2);
  assert.equal(e.DB.raw.prepare('SELECT n FROM hourly').get().n, 3);
});

test('manual runs (interval under 60) are stored but not rolled up', async () => {
  const e = env();
  await post(e, AT, { samples: [amaru(base + 10, { interval_s: 20 }), amaru(base + 310, { interval_s: 300 })] });
  assert.equal(e.DB.raw.prepare('SELECT COUNT(*) AS n FROM samples').get().n, 2);
  assert.equal(e.DB.raw.prepare('SELECT n FROM hourly').get().n, 1);
});

test('read API: validation, shape, headers', async () => {
  const e = env();
  assert.equal((await get(e, '/api/summary?range=1y')).status, 400);
  assert.equal((await get(e, '/api/series?range=')).status, 400);
  assert.equal((await get(e, '/api/nothing')).status, 404);
  const empty = await get(e, '/api/summary');
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get('access-control-allow-origin'), '*');
  assert.equal(empty.headers.get('cache-control'), 'public, max-age=300');
  assert.match(empty.headers.get('content-type'), /^application\/json; charset=utf-8/);
  const j = await empty.json();
  assert.equal(j.range, '7d');
  assert.equal(j.nodes.classic.status, 'waiting');
  assert.equal(j.nodes.amaru.stats, null);
  assert.equal(j.first_ts, null);

  await post(e, AT, { samples: [amaru(nowS() - 600), amaru(nowS() - 300)] });
  for (const range of ['24h', '7d', '30d', 'all']) {
    const s = await (await get(e, `/api/summary?range=${range}`)).json();
    assert.equal(s.nodes.amaru.status, 'live');
    assert.equal(s.nodes.amaru.stats.checks, 2);
    assert.equal(s.nodes.classic.stats, null);
    const t = await (await get(e, `/api/series?range=${range}`)).json();
    assert.ok(t.nodes.amaru.t.length >= 1);
    assert.equal(t.nodes.classic.t.length, 0);
  }
});

test('security and robots headers; non-production host is noindex', async () => {
  const e = env();
  const r = await get(e, '/api/summary');
  assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.ok(r.headers.get('content-security-policy').startsWith("default-src 'self'"));
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  const prod = await worker.fetch(new Request('https://compare.cardanode.com.au/robots.txt'), e, ctx);
  assert.equal(prod.headers.get('x-robots-tag'), null);
  assert.match(await prod.text(), /Allow: \//);
  const dev = await get(e, '/robots.txt');
  assert.equal(await dev.text(), 'User-agent: *\nDisallow: /\n');
  assert.equal((await get(e, '/og/2026-11-01.png')).status, 404);
  assert.equal((await get(e, '/og/2099-01-01.png')).status, 404);
});

test('24h summary starts on the hour that the hourly rows use', async () => {
  const e = env();
  await post(e, AT, { samples: [amaru(base + 100)] });
  const s = await (await get(e, '/api/summary?range=24h')).json();
  assert.equal(s.from % 3600, 0);
  assert.ok(s.to - s.from >= 86400 && s.to - s.from < 86400 + 3600);
});
