import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deltaE2000, toLab, parseCss, toHex, fromFigma, over } from '../src/core/color.js';

// Sharma, Wu & Dalal (2005) CIEDE2000 test data, pairs 1-6, 17-20 and 25 (Lab in, ΔE00 out, 4 d.p.).
const SHARMA = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
  [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
  [[50, -1.1848, -84.8006], [50, 0, -82.7485], 1.0],
  [[50, -0.9009, -85.5211], [50, 0, -82.7485], 1.0],
  [[50, 2.5, 0], [73, 25, -18], 27.1492],
  [[50, 2.5, 0], [61, -5, 29], 22.8977],
  [[50, 2.5, 0], [56, -27, -3], 31.903],
  [[50, 2.5, 0], [58, 24, 15], 19.4535],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
];

test('CIEDE2000 matches the Sharma et al. reference pairs', () => {
  for (const [a, b, want] of SHARMA) {
    const got = deltaE2000({ L: a[0], a: a[1], b: a[2] }, { L: b[0], a: b[1], b: b[2] });
    assert.ok(Math.abs(got - want) < 1e-4, `ΔE(${a}, ${b}) = ${got}, expected ${want}`);
  }
});

test('ΔE is zero for identical colours and symmetric', () => {
  const c1 = toLab({ r: 23, g: 43, b: 77 });
  const c2 = toLab({ r: 44, g: 62, b: 102 });
  assert.equal(deltaE2000(c1, c1), 0);
  assert.ok(Math.abs(deltaE2000(c1, c2) - deltaE2000(c2, c1)) < 1e-9);
});

test('sRGB to Lab: white, black and mid grey', () => {
  const w = toLab({ r: 255, g: 255, b: 255 });
  assert.ok(Math.abs(w.L - 100) < 0.01 && Math.abs(w.a) < 0.01 && Math.abs(w.b) < 0.01);
  const k = toLab({ r: 0, g: 0, b: 0 });
  assert.ok(Math.abs(k.L) < 1e-9);
  const g = toLab({ r: 119, g: 119, b: 119 });
  assert.ok(Math.abs(g.L - 50.03) < 0.1, `L=${g.L}`);
});

test('parses CSS colour syntaxes from getComputedStyle', () => {
  assert.deepEqual(parseCss('rgb(23, 43, 77)'), { r: 23, g: 43, b: 77, a: 1 });
  assert.deepEqual(parseCss('rgba(12, 102, 228, 0.5)'), { r: 12, g: 102, b: 228, a: 0.5 });
  assert.deepEqual(parseCss('rgb(12 102 228 / 0.25)'), { r: 12, g: 102, b: 228, a: 0.25 });
  assert.deepEqual(parseCss('#0C66E4'), { r: 12, g: 102, b: 228, a: 1 });
  assert.deepEqual(parseCss('#abc'), { r: 170, g: 187, b: 204, a: 1 });
  assert.deepEqual(parseCss('color(srgb 1 0 0)'), { r: 255, g: 0, b: 0, a: 1 });
  assert.equal(parseCss('transparent'), null);
  assert.equal(parseCss('nonsense'), null);
});

test('hex round trip and Figma 0..1 colours', () => {
  assert.equal(toHex({ r: 12, g: 102, b: 228, a: 1 }), '#0c66e4');
  assert.equal(toHex({ r: 12, g: 102, b: 228, a: 0.5 }), '#0c66e480');
  assert.deepEqual(fromFigma({ r: 12 / 255, g: 102 / 255, b: 228 / 255, a: 1 }, 0.5), { r: 12, g: 102, b: 228, a: 0.5 });
});

test('compositing over a backdrop', () => {
  assert.deepEqual(over({ r: 0, g: 0, b: 0, a: 0.5 }), { r: 128, g: 128, b: 128, a: 1 });
});
