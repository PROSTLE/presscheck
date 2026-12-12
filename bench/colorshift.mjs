// Make a colour that differs from the original by a target CIEDE2000, by moving CIE L* only.
import { toLab, deltaE2000, parseCss, toHex } from '../src/core/color.js';

function labToRgb({ L, a, b }) {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (t) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  const X = inv(fx) * 0.95047;
  const Y = inv(fy);
  const Z = inv(fz) * 1.08883;
  const lin = [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z];
  const enc = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
  return lin.map((c) => Math.min(255, Math.max(0, Math.round(enc(Math.min(1, Math.max(0, c)))))));
}

export function shiftToDeltaE(cssColor, target) {
  const c = parseCss(cssColor);
  const lab = toLab(c);
  const dir = lab.L > 50 ? -1 : 1;
  let lo = 0;
  let hi = 60;
  let best = null;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const [r, g, b] = labToRgb({ L: lab.L + dir * mid, a: lab.a, b: lab.b });
    const de = deltaE2000(lab, toLab({ r, g, b }));
    if (!best || Math.abs(de - target) < Math.abs(best.de - target)) best = { r, g, b, de };
    if (de < target) lo = mid;
    else hi = mid;
  }
  return { css: `rgb(${best.r}, ${best.g}, ${best.b})`, hex: toHex({ ...best, a: 1 }), deltaE: best.de, original: toHex(c) };
}
