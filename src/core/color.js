// Colour parsing and CIEDE2000 colour difference.
// Pure functions, no dependencies. Colours are {r,g,b,a} with r,g,b in 0..255 and a in 0..1.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function rgba(r, g, b, a = 1) {
  return { r: clamp(Math.round(r), 0, 255), g: clamp(Math.round(g), 0, 255), b: clamp(Math.round(b), 0, 255), a: clamp(a, 0, 1) };
}

/** Figma colour {r,g,b,a} in 0..1, with an extra opacity multiplier. */
export function fromFigma(c, opacity = 1) {
  if (!c) return null;
  return rgba(c.r * 255, c.g * 255, c.b * 255, (c.a ?? 1) * opacity);
}

/** Parse CSS colour strings produced by getComputedStyle, plus hex. Returns null for unknown or transparent. */
export function parseCss(str) {
  if (str == null) return null;
  if (typeof str === 'object') return rgba(str.r, str.g, str.b, str.a ?? 1);
  const s = String(str).trim().toLowerCase();
  if (s === 'transparent' || s === 'none' || s === '') return null;
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return rgba(n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1);
  }
  m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].replace('/', ' ').split(/[\s,]+/).filter(Boolean);
    const num = (p, scale) => (p.endsWith('%') ? (parseFloat(p) / 100) * scale : parseFloat(p));
    const [r, g, b] = parts.slice(0, 3).map((p) => num(p, 255));
    const a = parts[3] !== undefined ? num(parts[3], 1) : 1;
    if ([r, g, b, a].some((v) => Number.isNaN(v))) return null;
    return rgba(r, g, b, a);
  }
  m = s.match(/^color\(srgb\s+([^)]+)\)$/);
  if (m) {
    const parts = m[1].replace('/', ' ').split(/\s+/).filter(Boolean).map(parseFloat);
    return rgba(parts[0] * 255, parts[1] * 255, parts[2] * 255, parts[3] ?? 1);
  }
  return null;
}

export function toHex(c) {
  if (!c) return 'transparent';
  const h = (v) => v.toString(16).padStart(2, '0');
  const base = `#${h(c.r)}${h(c.g)}${h(c.b)}`;
  return c.a < 0.999 ? `${base}${h(Math.round(c.a * 255))}` : base;
}

/** Composite a (possibly translucent) colour over a backdrop (default white). */
export function over(c, backdrop = { r: 255, g: 255, b: 255, a: 1 }) {
  if (!c) return backdrop;
  const a = c.a;
  return rgba(c.r * a + backdrop.r * (1 - a), c.g * a + backdrop.g * (1 - a), c.b * a + backdrop.b * (1 - a), 1);
}

function srgbToLinear(v) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** sRGB (0..255) to CIE L*a*b* with a D65 white point. */
export function toLab(c) {
  const r = srgbToLinear(c.r);
  const g = srgbToLinear(c.g);
  const b = srgbToLinear(c.b);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

const deg = (r) => (r * 180) / Math.PI;
const rad = (d) => (d * Math.PI) / 180;

/** CIEDE2000 (Sharma, Wu, Dalal 2005), kL = kC = kH = 1. */
export function deltaE2000(lab1, lab2) {
  const { L: L1, a: a1, b: b1 } = lab1;
  const { L: L2, a: a2, b: b2 } = lab2;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hp = (a, b) => {
    if (a === 0 && b === 0) return 0;
    const h = deg(Math.atan2(b, a));
    return h >= 0 ? h : h + 360;
  };
  const h1p = hp(a1p, b1);
  const h2p = hp(a2p, b2);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp;
  if (C1p * C2p === 0) dhp = 0;
  else if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
  else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
  else dhp = h2p - h1p + 360;
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp;
  if (C1p * C2p === 0) hbarp = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
  else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
  else hbarp = (h1p + h2p - 360) / 2;
  const T =
    1 -
    0.17 * Math.cos(rad(hbarp - 30)) +
    0.24 * Math.cos(rad(2 * hbarp)) +
    0.32 * Math.cos(rad(3 * hbarp + 6)) -
    0.2 * Math.cos(rad(4 * hbarp - 63));
  const dTheta = 30 * Math.exp(-(((hbarp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbarp ** 7 / (Cbarp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbarp - 50) ** 2) / Math.sqrt(20 + (Lbarp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

/** ΔE2000 between two colours after compositing each over the given backdrop. */
export function colorDistance(c1, c2, backdrop) {
  return deltaE2000(toLab(over(c1, backdrop)), toLab(over(c2, backdrop)));
}

/** Rough "is this paint visible against the backdrop" test. */
export function isVisibleAgainst(c, backdrop) {
  if (!c || c.a < 0.02) return false;
  return colorDistance(c, backdrop ?? { r: 255, g: 255, b: 255, a: 1 }, { r: 255, g: 255, b: 255, a: 1 }) >= 1;
}
