// Helpers for the edge HTML injection. Pure, no Workers globals.


const UNSAFE_IN_SCRIPT = new RegExp('[<>&' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');

// Escapes JSON so it is safe inside a JSON script block.
export function escapeJsonForScript(json) {
  return json.replace(UNSAFE_IN_SCRIPT, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

// Date as YYYY-MM-DD in UTC+10 (no daylight saving).
export function ogDate(ms) {
  return new Date(ms + 10 * 3600 * 1000).toISOString().slice(0, 10);
}

export function validOgDate(date, nowMs) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  if (Number.isNaN(Date.parse(date + 'T00:00:00Z'))) return false;
  if (new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) return false;
  const tomorrow = ogDate(nowMs + 86400 * 1000);
  return date >= '2026-12-01' && date <= tomorrow;
}

// "/styles/app.css" becomes "/styles/app.css?v=sha". Only local CSS and JS.
export function stampedUrl(value, sha) {
  if (!value || !sha || value.includes('?')) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  if (!/\.(?:css|m?js)$/i.test(value)) return null;
  return `${value}?v=${sha}`;
}

export function robotsTxt(isProd, prodHost) {
  return isProd
    ? `User-agent: *\nAllow: /\n\nSitemap: https://${prodHost}/sitemap.xml\n`
    : `User-agent: *\nDisallow: /\n`;
}

export function sitemapXml(prodHost, lastmod) {
  const url = (p) => `  <url><loc>https://${prodHost}${p}</loc><lastmod>${lastmod}</lastmod></url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${url('/')}\n${url('/privacy/')}\n</urlset>\n`;
}
