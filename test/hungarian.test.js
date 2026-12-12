import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveAssignment, matchWithThreshold } from '../src/core/hungarian.js';
import { rng } from './helpers.js';

function bruteForce(cost) {
  const n = cost.length;
  const m = cost[0].length;
  let best = Infinity;
  const used = new Array(m).fill(false);
  const rec = (i, acc) => {
    if (acc >= best) return;
    if (i === Math.min(n, m) && n <= m) {
      best = acc;
      return;
    }
    if (n > m) {
      // choose which rows get a column: permute columns over rows
      return;
    }
    for (let j = 0; j < m; j++) {
      if (used[j]) continue;
      used[j] = true;
      rec(i + 1, acc + cost[i][j]);
      used[j] = false;
    }
  };
  rec(0, 0);
  return best;
}

test('optimal on known small matrices', () => {
  const c = [
    [4, 1, 3],
    [2, 0, 5],
    [3, 2, 2],
  ];
  const { assignment, cost } = solveAssignment(c);
  assert.equal(cost, 5);
  assert.deepEqual([...assignment].sort(), [0, 1, 2]);
});

test('property: equals brute force on 300 random matrices (square and wide)', () => {
  const r = rng(42);
  for (let t = 0; t < 300; t++) {
    const n = 1 + Math.floor(r() * 6);
    const m = n + Math.floor(r() * 3);
    const cost = Array.from({ length: n }, () => Array.from({ length: m }, () => Math.round(r() * 100) / 10));
    const { assignment, cost: got } = solveAssignment(cost);
    assert.ok(Math.abs(got - bruteForce(cost)) < 1e-9, `trial ${t}`);
    assert.equal(new Set(assignment).size, n, 'each row gets a distinct column');
  }
});

test('tall matrices are transposed correctly', () => {
  const r = rng(7);
  for (let t = 0; t < 100; t++) {
    const m = 1 + Math.floor(r() * 5);
    const n = m + 1 + Math.floor(r() * 3);
    const cost = Array.from({ length: n }, () => Array.from({ length: m }, () => r()));
    const T = cost[0].map((_, j) => cost.map((row) => row[j]));
    const a = solveAssignment(cost);
    const b = solveAssignment(T);
    assert.ok(Math.abs(a.cost - b.cost) < 1e-9);
    assert.equal(a.assignment.filter((j) => j >= 0).length, m);
  }
});

test('threshold leaves expensive pairs unmatched', () => {
  const cost = [
    [0.1, 0.9],
    [0.9, 0.95],
  ];
  const { pairs, unmatchedRows, unmatchedCols } = matchWithThreshold(cost, 0.6);
  assert.deepEqual(pairs, [[0, 0]]);
  assert.deepEqual(unmatchedRows, [1]);
  assert.deepEqual(unmatchedCols, [1]);
});

test('empty inputs', () => {
  assert.deepEqual(solveAssignment([]).assignment, []);
  assert.deepEqual(matchWithThreshold([], 0.5).pairs, []);
});
