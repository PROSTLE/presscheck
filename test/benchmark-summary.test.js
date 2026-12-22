// The Proof view's benchmark numbers come from bench/results; this checks them against the saved evidence files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BENCHMARK } from '../src/generated/benchmark.js';
import { benchmarkModuleText } from '../scripts/gen-benchmark.mjs';

const row = (file, heading) => {
  const text = fs.readFileSync(file, 'utf8');
  const block = text.slice(text.indexOf(heading));
  const m = block.match(/\n\s+ALL\s+(\d+)\s+([\d.]+)% \[(\d+)–(\d+)%\]\s+([\d.]+)%\s+([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s+([\d.]+)%/);
  return { n: +m[1], detected: +m[2], ci: [+m[3], +m[4]], valueCorrect: +m[5], falsePerCase: +m[6], pixelDesign: +m[7], pixelBuild: +m[9] };
};

test('generated benchmark summary is current', () => {
  assert.equal(fs.readFileSync(new URL('../src/generated/benchmark.js', import.meta.url), 'utf8'), benchmarkModuleText());
});

test('Proof view numbers equal the evidence files, row for row', () => {
  const v1 = BENCHMARK.find((r) => r.id === 'v1');
  assert.deepEqual(v1.all, row('docs/evidence/benchmark-v1-preregistered.txt', 'HELD-OUT screens'));
  const v2 = BENCHMARK.find((r) => r.id === 'v2');
  assert.deepEqual(v2.all, row('docs/evidence/benchmark-v2.txt', 'FRESH HELD-OUT'));
  assert.equal(v1.all.detected, 96.8);
  assert.equal(v1.misses.length, 4);
  const cur = BENCHMARK.find((r) => r.id === 'v4.2');
  const parts = ['FRESH HELD-OUT', 'HELD-OUT screens (checkout', 'Development screens'].map((h) => row('docs/evidence/benchmark-v4.2.txt', h));
  assert.equal(parts.reduce((a, p) => a + p.n, 0), cur.all.n, 'the three v4.2 tables add up to all counted cases');
  const text = fs.readFileSync('docs/evidence/benchmark-v4.2.txt', 'utf8');
  const invisible = Number(text.match(/render identically \(radius beyond half the element, scaled down by CSS\) — (\d+), not counted/)[1]);
  assert.equal(cur.all.n + invisible, 381, 'every planted case is either counted or listed as rendering identically');
  assert.ok(parts.every((p) => p.detected === 100));
  assert.equal(cur.all.detected, 100);
  assert.equal(cur.unbiased, false);
});
