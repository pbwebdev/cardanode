// Constant-time token check. SHA-256 both sides so lengths always match, then
// compare with timingSafeEqual (Workers) or a fixed-length XOR loop (Node tests).
import { NODE_ORDER } from './config.js';

const enc = new TextEncoder();

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

function equalDigests(a, b) {
  if (typeof crypto.subtle.timingSafeEqual === 'function') return crypto.subtle.timingSafeEqual(a, b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function bearerToken(headerValue) {
  if (typeof headerValue !== 'string') return null;
  const m = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(headerValue);
  return m ? m[1] : null;
}

// secrets: { amaru: string|undefined, classic: string|undefined }.
// Returns the label the token belongs to, or null. Always checks every label.
export async function labelForToken(headerValue, secrets) {
  const token = bearerToken(headerValue);
  if (!token) return null;
  const given = await sha256(token);
  let found = null;
  for (const label of NODE_ORDER) {
    const secret = secrets[label];
    if (typeof secret !== 'string' || secret.length === 0) continue;
    const ok = equalDigests(given, await sha256(secret));
    if (ok && found === null) found = label;
  }
  return found;
}
