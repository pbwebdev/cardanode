/*
  Cloudflare Worker: compare.cardanode.com.au

  Endpoints:
    POST /api/ingest   bearer token, JSON { samples: [...] }, up to 500 per request
    GET  /api/summary  ?range=24h|7d|30d|all  (cached 300 s)
    GET  /api/series   ?range=24h|7d|30d|all  (cached 300 s)
    GET  /og/<YYYY-MM-DD>.png, /og.png, /robots.txt, /sitemap.xml

  Everything else is a static asset. HTML gets one HTMLRewriter pass: build
  SHA, noindex off the production host, OG image URL, cache busting and the
  initial summary JSON.
*/

import { VERSION } from './version-data.js';
import { MAX_BATCH, MAX_BODY_BYTES, CACHE_TTL_S, RANGE_SECONDS } from './lib/config.js';
import { labelForToken } from './lib/auth.js';
import { hasLabelMismatch } from './lib/validate.js';
import { processIngest } from './lib/ingest.js';
import { getSummary, getSeries, parseRange } from './lib/api.js';
import { escapeJsonForScript, ogDate, validOgDate, stampedUrl, robotsTxt, sitemapXml } from './lib/html.js';
import { cardFigures } from './lib/card.js';
import { OG_DESIGN } from './lib/og-template.js';

const DEFAULT_PROD_HOST = 'compare.cardanode.com.au';

const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self' https://www.googletagmanager.com; style-src 'self'; " +
    "img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com; " +
    "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; " +
    "font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=(), usb=()',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-frame-options': 'DENY',
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let res;
    try {
      res = await route(request, env, ctx, url);
    } catch (err) {
      // Never log bodies, tokens or headers: name and message only.
      console.error('unhandled', err && err.name, err && err.message);
      res = json({ error: 'internal' }, 500);
    }
    return finalize(res, env, url);
  },
};

function prodHost(env) {
  return (env && env.PROD_HOST) || DEFAULT_PROD_HOST;
}

function isProd(env, url) {
  return url.hostname === prodHost(env);
}

async function route(request, env, ctx, url) {
  const path = url.pathname;

  if (path === '/api/ingest') return handleIngest(request, env);
  if (path === '/api/summary' || path === '/api/series') return handleRead(request, env, ctx, url);
  if (path.startsWith('/api/')) return json({ error: 'not_found' }, 404, { 'access-control-allow-origin': '*' });

  if (path === '/robots.txt') return text(robotsTxt(isProd(env, url), prodHost(env)), 'text/plain; charset=utf-8', 'public, max-age=3600');
  if (path === '/sitemap.xml') {
    return text(sitemapXml(prodHost(env), VERSION.builtAt.slice(0, 10)), 'application/xml; charset=utf-8', 'public, max-age=3600');
  }

  if (path === '/og.png') return handleOg(request, env, ctx, url, ogDate(Date.now()));
  const og = /^\/og\/([^/]+)\.png$/.exec(path);
  if (og) {
    if (!validOgDate(og[1], Date.now())) return json({ error: 'not_found' }, 404);
    return handleOg(request, env, ctx, url, og[1]);
  }

  return handleAsset(request, env, ctx, url);
}

/* ---------------- helpers ---------------- */

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

function text(body, type, cache) {
  return new Response(body, { headers: { 'content-type': type, 'cache-control': cache } });
}

// Security headers on everything, and noindex on every non-production host.
function finalize(res, env, url) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) h.set(k, v);
  if (!isProd(env, url)) h.set('x-robots-tag', 'noindex, nofollow');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

function edgeCache() {
  return typeof caches !== 'undefined' && caches.default ? caches.default : null;
}

/* ---------------- ingest ---------------- */

// Reads the body, giving up as soon as it passes the limit. Returns null when too big.
async function readLimited(request, limit) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      try { await reader.cancel(); } catch { /* ignore */ }
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { all.set(c, off); off += c.byteLength; }
  return new TextDecoder().decode(all);
}

async function handleIngest(request, env) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { allow: 'POST' });

  const label = await labelForToken(request.headers.get('authorization'), {
    amaru: env.INGEST_TOKEN_AMARU,
    classic: env.INGEST_TOKEN_CLASSIC,
  });
  if (!label) return json({ error: 'unauthorized' }, 401, { 'www-authenticate': 'Bearer' });

  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json({ error: 'too_large' }, 413);

  const body = await readLimited(request, MAX_BODY_BYTES);
  if (body === null) return json({ error: 'too_large' }, 413);

  let data;
  try { data = JSON.parse(body); } catch { return json({ error: 'bad_json' }, 400); }
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.samples)) {
    return json({ error: 'bad_request' }, 400);
  }
  const samples = data.samples;
  if (samples.length > MAX_BATCH) return json({ error: 'too_many_samples' }, 413);
  if (samples.length === 0) return json({ ok: true, accepted: 0, duplicates: 0, skipped: 0 });
  if (hasLabelMismatch(samples, label)) return json({ error: 'label_mismatch' }, 422);

  const out = await processIngest(env.DB, label, samples, Math.floor(Date.now() / 1000));
  return json({ ok: true, accepted: out.accepted, duplicates: out.duplicates, skipped: out.skipped });
}

/* ---------------- read API ---------------- */

const READ_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': `public, max-age=${CACHE_TTL_S}`,
  'access-control-allow-origin': '*',
};

// Returns the JSON text for summary or series, using the edge cache when present.
async function cachedJson(kind, env, ctx, origin, range) {
  const cache = edgeCache();
  const key = cache ? new Request(`${origin}/api/${kind}?range=${range}`) : null;
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit.text();
  }
  const nowS = Math.floor(Date.now() / 1000);
  const data = kind === 'summary' ? await getSummary(env.DB, range, nowS) : await getSeries(env.DB, range, nowS);
  const body = JSON.stringify(data);
  if (cache) ctx.waitUntil(cache.put(key, new Response(body, { headers: READ_HEADERS })));
  return body;
}

async function handleRead(request, env, ctx, url) {
  const cors = { 'access-control-allow-origin': '*' };
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'access-control-allow-methods': 'GET, HEAD, OPTIONS', 'access-control-max-age': '86400' } });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json({ error: 'method_not_allowed' }, 405, { allow: 'GET, HEAD, OPTIONS', ...cors });
  }
  const range = parseRange(url.searchParams.get('range'));
  if (!range) return json({ error: 'bad_range', allowed: Object.keys(RANGE_SECONDS) }, 400, cors);
  const kind = url.pathname === '/api/summary' ? 'summary' : 'series';
  const body = await cachedJson(kind, env, ctx, url.origin, range);
  return new Response(body, { headers: READ_HEADERS });
}

/* ---------------- OG image ---------------- */

async function handleOg(request, env, ctx, url, date) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method_not_allowed' }, 405);
  // A date after today (UTC+10) would be cached with today's numbers, so it is never cached.
  const future = date > ogDate(Date.now());
  const cache = future ? null : edgeCache();
  // The design number is in the key, so a new design never serves an old cached card.
  const key = cache ? new Request(`${url.origin}/og/${date}.png?design=${OG_DESIGN}`) : null;
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  let png = null;
  let card = null;
  try {
    const [summary, series] = await Promise.all([
      cachedJson('summary', env, ctx, url.origin, '7d'),
      cachedJson('series', env, ctx, url.origin, '7d'),
    ]);
    card = cardFigures(JSON.parse(summary), JSON.parse(series));
    // Loaded on demand: keeps the wasm renderer out of every other request and out of Node tests.
    const { renderOgPng } = await import('./lib/og.js');
    png = await renderOgPng(card, { date, env });
  } catch (err) {
    console.error('og render failed', err && err.name, err && err.message);
  }
  if (png) {
    // A card with a missing figure (say, in the hour after a ledger change) is kept
    // for 10 minutes, not the whole day, so the figures fill in once readings arrive.
    const complete = Object.values(card.nodes).every((n) => n.rss_gb !== null && n.cpu_cores !== null && n.within1_pct !== null);
    const maxAge = complete ? 86400 : 600;
    const res = new Response(png, { headers: { 'content-type': 'image/png', 'cache-control': future ? 'no-store' : `public, max-age=${maxAge}` } });
    if (cache) ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  }
  const fallback = await env.ASSETS.fetch(new Request(new URL('/og-default.png', url), { method: 'GET' }));
  if (!fallback.ok) return json({ error: 'not_found' }, 404);
  const h = new Headers(fallback.headers);
  h.set('cache-control', future ? 'no-store' : 'public, max-age=300');
  return new Response(fallback.body, { status: 200, headers: h });
}

/* ---------------- static assets and HTML ---------------- */

function looksLikeHtmlPath(pathname) {
  return pathname.endsWith('/') || pathname.endsWith('.html') || !/\.[a-z0-9]{2,5}$/i.test(pathname);
}

function assetCacheControl(pathname) {
  if (looksLikeHtmlPath(pathname)) return 'public, max-age=0, must-revalidate';
  if (pathname === '/og-default.png') return 'public, max-age=86400';
  if (/\.(?:jpe?g|png|webp|gif|svg|ico|avif|woff2?|otf|ttf|eot|css|m?js)$/i.test(pathname)) return 'public, max-age=31536000, immutable';
  if (/\.(?:json|txt|xml|webmanifest)$/i.test(pathname)) return 'public, max-age=3600';
  return null;
}

async function handleAsset(request, env, ctx, url) {
  const htmlPath = looksLikeHtmlPath(url.pathname);
  let req = request;
  if (htmlPath) {
    // The body is rewritten per request, so never answer a conditional request from the asset's ETag.
    const headers = new Headers(request.headers);
    headers.delete('if-none-match');
    headers.delete('if-modified-since');
    req = new Request(request, { headers });
  }
  const res = await env.ASSETS.fetch(req);
  const type = res.headers.get('content-type') || '';
  if (type.includes('text/html')) return transformHtml(res, request, env, ctx, url);

  if (!res.ok || res.status === 304) return res;
  const cc = assetCacheControl(url.pathname);
  if (!cc) return res;
  const h = new Headers(res.headers);
  h.set('cache-control', cc);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

async function transformHtml(res, request, env, ctx, url) {
  const sha = VERSION.sha;
  const prod = isProd(env, url);
  const origin = prod ? `https://${prodHost(env)}` : url.origin;
  // ?v changes with the design, so social sites fetch the new card the same day.
  const ogUrl = `${origin}/og/${ogDate(Date.now())}.png?v=${OG_DESIGN}`;
  const isIndex = url.pathname === '/' || url.pathname === '/index.html';

  let initial = null;
  if (isIndex && res.ok) {
    try {
      const range = parseRange(url.searchParams.get('range')) || '7d';
      initial = escapeJsonForScript(await cachedJson('summary', env, ctx, url.origin, range));
    } catch (err) {
      console.error('initial summary failed', err && err.name, err && err.message);
    }
  }

  const stamp = (attr) => ({
    element(el) {
      const next = stampedUrl(el.getAttribute(attr), sha !== 'dev' ? sha : null);
      if (next) el.setAttribute(attr, next);
    },
  });

  const rw = new HTMLRewriter()
    .on('meta[name="build-sha"]', { element(el) { el.setAttribute('content', sha); } })
    .on('#build-sha', { element(el) { el.setInnerContent(sha); } })
    .on('meta[property="og:image"]', { element(el) { el.setAttribute('content', ogUrl); } })
    .on('meta[name="twitter:image"]', { element(el) { el.setAttribute('content', ogUrl); } })
    .on('link[rel~="stylesheet"][href^="/"]', stamp('href'))
    .on('script[src^="/"]', stamp('src'));
  if (!prod) rw.on('meta[name="robots"]', { element(el) { el.setAttribute('content', 'noindex, nofollow'); } });
  if (initial !== null) rw.on('script#initial-summary', { element(el) { el.setInnerContent(initial, { html: true }); } });

  const out = rw.transform(res);
  const h = new Headers(out.headers);
  h.set('cache-control', 'public, max-age=0, must-revalidate');
  h.delete('etag');
  return new Response(out.body, { status: out.status, statusText: out.statusText, headers: h });
}
