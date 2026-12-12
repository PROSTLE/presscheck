// Emits random colour pairs and cost matrices with Press Check's answers, for tools/crosscheck/check.py.
import fs from 'node:fs';
import { deltaE2000, toLab } from '../../src/core/color.js';
import { solveAssignment } from '../../src/core/hungarian.js';
let a = 20261212 >>> 0;
const r = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (n) => Math.floor(r() * n);
const colours = [];
for (let i = 0; i < 2000; i++) {
  const c1 = { r: ri(256), g: ri(256), b: ri(256) };
  // half the pairs are near each other, where thresholds matter
  const c2 = i % 2 ? { r: ri(256), g: ri(256), b: ri(256) } : { r: Math.min(255, Math.max(0, c1.r + ri(21) - 10)), g: Math.min(255, Math.max(0, c1.g + ri(21) - 10)), b: Math.min(255, Math.max(0, c1.b + ri(21) - 10)) };
  const l1 = toLab(c1); const l2 = toLab(c2);
  colours.push({ c1, c2, lab1: l1, lab2: l2, de: deltaE2000(l1, l2) });
}
const matrices = [];
for (let i = 0; i < 300; i++) {
  const n = 1 + ri(25); const m = 1 + ri(25);
  const cost = Array.from({ length: n }, () => Array.from({ length: m }, () => Math.round(r() * 1000) / 100));
  matrices.push({ cost, total: solveAssignment(cost).cost });
}
fs.writeFileSync(process.argv[2], JSON.stringify({ colours, matrices }));
