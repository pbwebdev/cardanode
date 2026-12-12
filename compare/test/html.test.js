import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeJsonForScript, ogDate, validOgDate, stampedUrl, robotsTxt, sitemapXml } from '../src/lib/html.js';

test('escapes script-breaking characters in JSON', () => {
  const out = escapeJsonForScript('{"a":"</script><b>&\u2028\u2029"}');
  assert.ok(!/[<>&\u2028\u2029]/.test(out));
  assert.ok(out.includes('\\u003c/script\\u003e'));
  assert.ok(out.includes('\\u0026'));
  assert.ok(out.includes('\\u2028') && out.includes('\\u2029'));
  assert.deepEqual(JSON.parse(out), { a: '</script><b>&\u2028\u2029' });
});

test('OG date is UTC+10', () => {
  assert.equal(ogDate(Date.parse('2026-12-12T13:59:59Z')), '2026-12-12');
  assert.equal(ogDate(Date.parse('2026-12-12T14:00:00Z')), '2026-12-13');
});

test('OG date window', () => {
  const now = Date.parse('2026-12-12T02:00:00Z'); // 12 Dec at UTC+10
  assert.equal(validOgDate('2026-12-12', now), true);
  assert.equal(validOgDate('2026-12-13', now), true);
  assert.equal(validOgDate('2026-12-14', now), false);
  assert.equal(validOgDate('2026-12-01', now), true);
  assert.equal(validOgDate('2026-11-30', now), false);
  assert.equal(validOgDate('2026-02-30', now), false);
  assert.equal(validOgDate('2026-12-1', now), false);
  assert.equal(validOgDate('abc', now), false);
});

test('stamping only local css and js without a query', () => {
  assert.equal(stampedUrl('/styles/a.css', 'abc1234'), '/styles/a.css?v=abc1234');
  assert.equal(stampedUrl('/scripts/a.js?v=1', 'abc1234'), null);
  assert.equal(stampedUrl('//evil.com/a.js', 'abc1234'), null);
  assert.equal(stampedUrl('/favicon.ico', 'abc1234'), null);
  assert.equal(stampedUrl('/a.css', null), null);
});

test('robots and sitemap', () => {
  assert.ok(robotsTxt(true, 'compare.cardanode.com.au').includes('Allow: /'));
  assert.ok(robotsTxt(true, 'compare.cardanode.com.au').includes('Sitemap: https://compare.cardanode.com.au/sitemap.xml'));
  assert.equal(robotsTxt(false, 'x'), 'User-agent: *\nDisallow: /\n');
  const x = sitemapXml('compare.cardanode.com.au', '2026-12-12');
  assert.ok(x.includes('<loc>https://compare.cardanode.com.au/</loc>') && x.includes('/privacy/') && x.includes('2026-12-12'));
});
