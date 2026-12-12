// Fingerprints used by the Proof view. The same code runs in the Forge function (Node 22) and in the
// browser, so "re-run in your browser" can show that both produce the identical result fingerprint.

/** SHA-256 of a string, hex. Uses WebCrypto, available in Node >= 20 and in every secure browser context. */
export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const r2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v ?? null);

/**
 * Canonical text of what a check decided: the score and every deviation's identity, severity, values and
 * root-cause link. Numbers are rounded to 0.01 so last-bit floating-point differences between JavaScript
 * engines cannot change the fingerprint.
 */
export function resultCanonical(result) {
  return JSON.stringify({
    v: 1,
    fidelity: result.fidelity,
    deviations: result.deviations.map((d) => [d.signature, d.severity, r2(d.expected), r2(d.actual), d.consequenceOf || null]),
  });
}

export const resultFingerprint = (result) => sha256Hex(resultCanonical(result));
