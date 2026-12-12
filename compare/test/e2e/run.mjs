// End to end run against a local `wrangler dev` (default http://127.0.0.1:8787).
// Usage: node test/e2e/run.mjs [baseUrl] [amaruFixtureJsonl]
// Tokens come from the environment, defaulting to the fake ones in .dev.vars.
// The expected numbers are computed here from the raw inputs, with no imports
// from src/lib, so a bug in the Worker maths cannot hide itself.
import { readFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://127.0.0.1:8787';
const FIXTURE = process.argv[3] || `${process.env.HOME}/compare-fixtures/amaru-samples.jsonl`;
const AT = process.env.TEST_AMARU_TOKEN || 'test-amaru-token-0000000000';
const CT = process.env.TEST_CLASSIC_TOKEN || 'test-classic-token-000000000';

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}
const near = (a, b, eps = 1e-6) => a !== null && b !== null && Math.abs(a - b) <= eps;

async function post(token, body, raw = false) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/ingest`, {
    method: 'POST',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
    body: raw ? body : JSON.stringify(body),
  });
  const ms = performance.now() - t0;
  let j = null;
  try { j = await res.json(); } catch { /* none */ }
  return { status: res.status, body: j, ms };
}
const getJson = async (p) => {
  const res = await fetch(`${BASE}${p}`);
  return { status: res.status, headers: res.headers, body: await res.json() };
};

/* ---------- synthetic Classic history: 8,640 samples, 30 days, 5 minute step ---------- */
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const between = (a, b) => a + rnd() * (b - a);
const r2 = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

const N = 8640;
const nowS = Math.floor(Date.now() / 1000);
const start = Math.floor(nowS / 300) * 300 - (N - 1) * 300;
const RESTART_AT = [5000, 7000];
const UPGRADE_AT = 7000;
const classicSamples = [];
let uptime = 40000;
for (let i = 0; i < N; i++) {
  const ts = start + i * 300;
  uptime += 300;
  if (RESTART_AT.includes(i)) uptime = 100;
  const manual = i % 864 === 5; // 10 manual runs
  classicSamples.push({
    v: 1, collector: '1.1.0', ts, label: 'classic', kind: 'cardano-node', cores: 6,
    mem_used_pct: r2(between(60, 80), 1), load1: r2(between(0.2, 1.5), 2),
    interval_s: i === 0 ? null : manual ? 30 : 300, node_up: rnd() > 0.01, restarts: 0, uptime_s: uptime,
    rss_mb: r2(between(10000, 14000), 1), conns: Math.round(between(20, 60)),
    cpu_cores: r2(between(0.3, 1.5), 3), cpu_pct_machine: 12,
    net_rx_bytes: Math.round(between(5e6, 2e7)), net_tx_bytes: Math.round(between(2e6, 1e7)),
    disk_used_gb: r2(200 + i / 100, 2), disk_total_gb: 320,
    version: i >= UPGRADE_AT ? '10.6.0' : '10.5.1', tip_slot: 205000000 + i * 300, block_height: 14000000 + i * 15,
    tip_lag_s: Math.round(between(2, 40)), cdf1: r2(between(0.9, 0.99), 3), cdf3: r2(between(0.97, 1), 3), cdf5: 1,
    lat_last_ms: Math.round(between(300, 2000)), prom_ok: true,
  });
}

/* ---------- independent expectations ---------- */
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const counted = (s) => s.interval_s === null || s.interval_s >= 60;
// Block delay leaves out catch-up (written out again here on purpose, not imported).
const delayOk = (s) => s.uptime_s != null && s.uptime_s - (s.interval_s ?? 300) >= 900 && !(s.catchup_blocks > 0) && !(s.tip_lag_s > 180);

function expectClassic(samples, from) {
  const fromHour = Math.floor(from / 3600) * 3600;
  const c = samples.filter((s) => counted(s) && s.ts >= fromHour);
  const secs = c.filter((s) => s.interval_s !== null).reduce((x, s) => x + s.interval_s, 0);
  const rx = c.filter((s) => s.interval_s !== null).reduce((x, s) => x + s.net_rx_bytes, 0);
  const d = c.filter(delayOk);
  return {
    checks: c.length,
    uptime_pct: r2((c.filter((s) => s.node_up).length / c.length) * 100, 1),
    within1: r2(avg(d.map((s) => s.cdf1)) * 100, 1),
    within3: r2(avg(d.map((s) => s.cdf3)) * 100, 1),
    sampled: Math.round(avg(d.map((s) => s.lat_last_ms))),
    cpu: r2(avg(c.map((s) => s.cpu_cores)), 3),
    rss_gb: r2(avg(c.map((s) => s.rss_mb)) / 1024, 2),
    conns: r2(avg(c.map((s) => s.conns)), 1),
    lag: r2(avg(c.map((s) => s.tip_lag_s)), 1),
    net_in: r2(((rx / secs) * 86400) / 1e9, 2),
    mem: r2(avg(c.map((s) => s.mem_used_pct)), 1),
    disk: c.filter((s) => s.disk_used_gb !== null).at(-1).disk_used_gb,
  };
}

function expectEvents(samples, from) {
  // naive scan over every sample, manual runs included
  let up = null, ver = null, restarts = 0, upgrades = 0;
  for (const s of samples) {
    if (up !== null && s.uptime_s < up && s.ts >= from) restarts++;
    up = s.uptime_s;
    if (ver !== null && s.version !== ver && s.ts >= from) upgrades++;
    ver = s.version;
  }
  return { restarts, upgrades };
}

const amaruRaw = readFileSync(FIXTURE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
function expectAmaru(samples, from) {
  const fromHour = Math.floor(from / 3600) * 3600;
  const c = samples.filter((s) => counted(s) && s.ts >= fromHour);
  const dc = c.filter(delayOk);
  const hours = new Map();
  for (const s of dc) { const h = Math.floor(s.ts / 3600) * 3600; (hours.get(h) || hours.set(h, []).get(h)).push(s); }
  const p50 = median([...hours.values()].map((l) => median(l.map((s) => s.lat_p50_ms))));
  const p95 = median([...hours.values()].map((l) => median(l.map((s) => s.lat_p95_ms))));
  const w = dc.filter((s) => s.lat_samples > 0);
  const W = w.reduce((x, s) => x + s.lat_samples, 0);
  return {
    checks: c.length,
    uptime_pct: r2((c.filter((s) => s.node_up).length / c.length) * 100, 1),
    p50: Math.round(p50), p95: Math.round(p95),
    max: Math.max(...dc.map((s) => s.lat_max_ms)),
    within1: r2((w.reduce((x, s) => x + s.cdf1 * s.lat_samples, 0) / W) * 100, 1),
    blocks: W,
    cpu: r2(avg(c.filter((s) => s.cpu_cores != null).map((s) => s.cpu_cores)), 3),
    rss_gb: r2(avg(c.map((s) => s.rss_mb)) / 1024, 2),
  };
}

/* ---------- run ---------- */
console.log(`Base ${BASE}`);

// 1. Real Amaru samples
let r = await post(AT, { samples: amaruRaw });
check('amaru fixture accepted', r.status === 200 && r.body.accepted === amaruRaw.length, JSON.stringify(r.body));
r = await post(AT, { samples: amaruRaw });
check('amaru fixture again: accepted 0', r.status === 200 && r.body.accepted === 0 && r.body.duplicates === amaruRaw.length, JSON.stringify(r.body));

// 2. error codes
r = await post(null, { samples: [] });
check('no token gives 401', r.status === 401 && r.body.error === 'unauthorized');
r = await post('wrong-token', { samples: [] });
check('bad token gives 401', r.status === 401);
r = await post(CT, { samples: [{ ...classicSamples[0], label: 'amaru' }] });
check('classic token with amaru label gives 422', r.status === 422 && r.body.error === 'label_mismatch');
r = await post(AT, { samples: [{ ...amaruRaw[0], label: 'classic' }] });
check('amaru token with classic label gives 422', r.status === 422);
r = await post(CT, { samples: Array.from({ length: 501 }, (_, i) => classicSamples[i]) });
check('501 samples gives 413', r.status === 413);
r = await post(CT, '{not json', true);
check('bad JSON gives 400', r.status === 400);
r = await post(CT, '{"samples":"x"}', true);
check('samples not an array gives 400', r.status === 400);
r = await post(CT, { samples: [] });
check('empty array gives 200', r.status === 200 && r.body.accepted === 0);
r = await post(CT, 'x'.repeat(1024 * 1024 + 10), true);
check('body over 1 MiB gives 413', r.status === 413);
const get405 = await fetch(`${BASE}/api/ingest`);
check('GET /api/ingest gives 405', get405.status === 405);

// 3. 30 day replay, 500 per batch, timed
const times = [];
let accepted = 0;
const t0 = performance.now();
for (let i = 0; i < N; i += 500) {
  const batch = classicSamples.slice(i, i + 500);
  const res = await post(CT, { samples: batch });
  times.push(res.ms);
  if (res.status !== 200) { check(`replay batch ${i / 500}`, false, `${res.status} ${JSON.stringify(res.body)}`); break; }
  accepted += res.body.accepted;
}
const total = performance.now() - t0;
check('30 day replay accepted all', accepted === N, `${accepted}/${N}`);
console.log(`REPLAY batches=${times.length} total=${(total / 1000).toFixed(2)}s per-batch min=${Math.min(...times).toFixed(0)}ms avg=${avg(times).toFixed(0)}ms max=${Math.max(...times).toFixed(0)}ms`);
r = await post(CT, { samples: classicSamples.slice(0, 500) });
check('replay batch again: accepted 0', r.body.accepted === 0 && r.body.duplicates === 500, JSON.stringify(r.body));

// 4. summary and series for every range
const SECS = { '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 };
for (const range of ['24h', '7d', '30d', 'all']) {
  const s = await getJson(`/api/summary?range=${range}`);
  check(`summary ${range} status and headers`, s.status === 200 && s.headers.get('access-control-allow-origin') === '*' && s.headers.get('cache-control') === 'public, max-age=300');
  const from = s.body.from;
  const cl = s.body.nodes.classic;
  const am = s.body.nodes.amaru;
  const e = expectClassic(classicSamples, from);
  const ev = expectEvents(classicSamples, from);
  const st = cl.stats;
  check(`summary ${range} classic checks`, st.checks === e.checks, `${st.checks} vs ${e.checks}`);
  check(`summary ${range} classic uptime`, near(st.uptime_pct, e.uptime_pct), `${st.uptime_pct} vs ${e.uptime_pct}`);
  check(`summary ${range} classic within1/3`, near(st.delay.within1_pct, e.within1) && near(st.delay.within3_pct, e.within3), `${st.delay.within1_pct}/${st.delay.within3_pct} vs ${e.within1}/${e.within3}`);
  check(`summary ${range} classic sampled_ms`, st.delay.sampled_ms === e.sampled, `${st.delay.sampled_ms} vs ${e.sampled}`);
  check(`summary ${range} classic cpu, rss, conns, lag`, near(st.cpu_cores, e.cpu) && near(st.rss_gb, e.rss_gb) && near(st.conns, e.conns) && near(st.tip_lag_s, e.lag), `${st.cpu_cores}/${st.rss_gb}/${st.conns}/${st.tip_lag_s} vs ${e.cpu}/${e.rss_gb}/${e.conns}/${e.lag}`);
  check(`summary ${range} classic net_in and mem, disk`, near(st.net_in_gb_day, e.net_in) && near(st.mem_pct, e.mem) && near(st.disk_used_gb, e.disk), `${st.net_in_gb_day}/${st.mem_pct}/${st.disk_used_gb} vs ${e.net_in}/${e.mem}/${e.disk}`);
  check(`summary ${range} classic restarts and upgrades`, st.restarts === ev.restarts && st.upgrades === ev.upgrades, `${st.restarts}/${st.upgrades} vs ${ev.restarts}/${ev.upgrades}`);
  check(`summary ${range} classic p50/p95/max/blocks null`, st.delay.p50_ms === null && st.delay.p95_ms === null && st.delay.max_ms === null && st.delay.blocks_measured === null);
  check(`summary ${range} classic version and status`, cl.version === '10.6.0' && cl.status === 'live', `${cl.version} ${cl.status}`);

  const ea = expectAmaru(amaruRaw, from);
  const sa = am.stats;
  check(`summary ${range} amaru stats`, sa.checks === ea.checks && near(sa.uptime_pct, ea.uptime_pct) && sa.delay.p50_ms === ea.p50 && sa.delay.p95_ms === ea.p95 && sa.delay.max_ms === ea.max && near(sa.delay.within1_pct, ea.within1) && sa.delay.blocks_measured === ea.blocks && near(sa.cpu_cores, ea.cpu) && near(sa.rss_gb, ea.rss_gb),
    `checks ${sa.checks}/${ea.checks} p50 ${sa.delay.p50_ms}/${ea.p50} p95 ${sa.delay.p95_ms}/${ea.p95} blocks ${sa.delay.blocks_measured}/${ea.blocks}`);
  if (range === '7d') console.log('SAMPLE amaru 7d stats: ' + JSON.stringify(am, null, 1).replace(/\n\s*/g, ' '));

  const t = await getJson(`/api/series?range=${range}`);
  const ser = t.body.nodes.classic;
  const lens = new Set(Object.values(ser).map((a) => a.length));
  check(`series ${range} equal lengths`, lens.size === 1);
  if (range === '24h') {
    const exp = classicSamples.filter((x) => counted(x) && x.ts >= from);
    check('series 24h point per counted sample', ser.t.length === exp.length && t.body.step === 300, `${ser.t.length} vs ${exp.length}`);
    const i = Math.floor(exp.length / 2);
    const x = exp[i];
    check('series 24h mid point values', ser.t[i] === x.ts && ser.delay_ms[i] === x.lat_last_ms && near(ser.within1[i], r2(x.cdf1 * 100, 1)) && near(ser.net_in_mb_h[i], r2(((x.net_rx_bytes / x.interval_s) * 3600) / 1e6, 2)) && ser.up_pct[i] === (x.node_up ? 100 : 0));
  } else if (range === '7d') {
    const fromHour = Math.floor(from / 3600) * 3600;
    const exp = classicSamples.filter((x) => counted(x) && x.ts >= fromHour);
    const hrs = new Set(exp.map((x) => Math.floor(x.ts / 3600) * 3600));
    check('series 7d point per hour', ser.t.length === hrs.size && t.body.step === 3600, `${ser.t.length} vs ${hrs.size}`);
    const h = ser.t[Math.floor(ser.t.length / 2)];
    const hs = exp.filter((x) => Math.floor(x.ts / 3600) * 3600 === h);
    const k = ser.t.indexOf(h);
    const secs = hs.filter((x) => x.interval_s !== null).reduce((a, x) => a + x.interval_s, 0);
    const rx = hs.filter((x) => x.interval_s !== null).reduce((a, x) => a + x.net_rx_bytes, 0);
    check('series 7d mid hour values', near(ser.delay_ms[k], r2(avg(hs.filter(delayOk).map((x) => x.lat_last_ms)), 1)) && near(ser.cpu[k], r2(avg(hs.map((x) => x.cpu_cores)), 3)) && near(ser.net_in_mb_h[k], r2(((rx / secs) * 3600) / 1e6, 2)), `${ser.delay_ms[k]} ${ser.cpu[k]} ${ser.net_in_mb_h[k]}`);
  } else {
    check(`series ${range} bucket count <= 360 and step`, ser.t.length <= 360 && t.body.step % 3600 === 0 && (range !== '30d' || t.body.step === 10800), `points ${ser.t.length} step ${t.body.step}`);
  }
  const evs = t.body.events.filter((x) => x.label === 'classic');
  check(`series ${range} events match`, evs.filter((x) => x.kind === 'restart').length === ev.restarts && evs.filter((x) => x.kind === 'upgrade').length === ev.upgrades);
}

for (const bad of ['/api/summary?range=1y', '/api/series?range=', '/api/series?range=7D']) {
  const res = await fetch(`${BASE}${bad}`);
  check(`${bad} gives 400`, res.status === 400);
}
check('unknown /api path gives 404', (await fetch(`${BASE}/api/zzz`)).status === 404);

// 5. pages (needs the built front end)
const robots = await fetch(`${BASE}/robots.txt`);
console.log(`robots.txt: ${robots.status} ${(await robots.text()).replace(/\n/g, ' | ')} x-robots-tag=${robots.headers.get('x-robots-tag')}`);
const page = await fetch(`${BASE}/`);
const html = await page.text();
const m = /<script[^>]*id="initial-summary"[^>]*>([\s\S]*?)<\/script>/.exec(html);
let injected = null;
try { injected = m ? JSON.parse(m[1]) : null; } catch { /* leave null */ }
check('index: initial-summary injected', !!injected && injected.nodes && injected.nodes.classic.stats !== null, `status ${page.status}`);
check('index: noindex meta and header on this host', /name="robots" content="noindex, nofollow"/.test(html) && page.headers.get('x-robots-tag') === 'noindex, nofollow');
check('index: og:image rewritten', /property="og:image" content="http[^"]+\/og\/\d{4}-\d{2}-\d{2}\.png"/.test(html));
const og = await fetch(`${BASE}/og.png`);
check('og.png serves the default image', og.status === 200 && (og.headers.get('content-type') || '').includes('image/png'), `status ${og.status} ${og.headers.get('content-type')}`);
const sm = await fetch(`${BASE}/sitemap.xml`);
check('sitemap.xml', sm.status === 200 && (await sm.text()).includes('https://compare.cardanode.com.au/privacy/'));

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 1 - 1 : 1);
