// Renders the 1200 x 630 social card. Returns a PNG as Uint8Array, or null on
// any problem so the route serves /og-default.png instead.
import { ImageResponse } from '@cf-wasm/og/workerd';
import { buildCard, OG_WIDTH, OG_HEIGHT, OG_FONT_FILES } from './og-template.js';

let fontCache = null;

async function loadFonts(env) {
  if (fontCache) return fontCache;
  const fonts = await Promise.all(
    OG_FONT_FILES.map(async (f) => {
      const res = await env.ASSETS.fetch(new Request(`https://assets.invalid/og-fonts/${f.file}`));
      if (!res.ok) throw new Error('font missing');
      return { name: f.name, weight: f.weight, style: 'normal', data: await res.arrayBuffer() };
    }),
  );
  fontCache = fonts;
  return fonts;
}

// card: figures from lib/card.js cardFigures().
export async function renderOgPng(card, opts = {}) {
  try {
    if (!card || !card.nodes || !card.nodes.classic || !card.nodes.amaru) return null;
    const { env, date } = opts;
    if (!env || !env.ASSETS) return null;
    const fonts = await loadFonts(env);
    const res = await ImageResponse.async(buildCard(card, date, 'live'), {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      format: 'png',
      fonts,
    });
    return new Uint8Array(await res.arrayBuffer());
  } catch (err) {
    console.error('og render error', err && err.name, err && err.message);
    return null;
  }
}
