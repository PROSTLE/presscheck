// Request signing shared by the CLI (sender) and the Forge web trigger (receiver).
// Signature = HMAC-SHA256(secret, `${timestamp}.${nonce}.${body}`), hex.
import crypto from 'node:crypto';

export const MAX_SKEW_MS = 5 * 60 * 1000;

export function sign(secret, timestamp, nonce, body) {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${nonce}.${body}`).digest('hex');
}

export function signedHeaders(secret, body, now = Date.now()) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const ts = String(now);
  return { 'x-presscheck-timestamp': ts, 'x-presscheck-nonce': nonce, 'x-presscheck-signature': `sha256=${sign(secret, ts, nonce, body)}` };
}

/**
 * Verify a signed request. `seenNonce(nonce)` must return true when the nonce was used before.
 * Returns { ok: true } or { ok: false, reason }.
 */
export async function verify({ secret, headers, body, now = Date.now(), seenNonce }) {
  const h = (k) => {
    const v = headers[k] ?? headers[k.toLowerCase()];
    return Array.isArray(v) ? v[0] : v;
  };
  const ts = h('x-presscheck-timestamp');
  const nonce = h('x-presscheck-nonce');
  const sig = h('x-presscheck-signature');
  if (!secret) return { ok: false, reason: 'not-configured' };
  if (!ts || !nonce || !sig) return { ok: false, reason: 'missing-headers' };
  if (!/^\d{10,16}$/.test(ts) || !/^[0-9a-f]{32}$/.test(nonce)) return { ok: false, reason: 'malformed-headers' };
  if (Math.abs(now - Number(ts)) > MAX_SKEW_MS) return { ok: false, reason: 'stale' };
  const want = Buffer.from(`sha256=${sign(secret, ts, nonce, body)}`);
  const got = Buffer.from(String(sig));
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return { ok: false, reason: 'bad-signature' };
  if (await seenNonce(nonce)) return { ok: false, reason: 'replay' };
  return { ok: true, nonce };
}
