// Minimum-cost assignment for a rectangular cost matrix (Hungarian algorithm with potentials, O(n^2 m)).
// Returns { assignment, cost } where assignment[i] is the column for row i, or -1 when rows > columns.

export function solveAssignment(cost) {
  const rows = cost.length;
  if (rows === 0) return { assignment: [], cost: 0 };
  const cols = cost[0].length;
  if (cols === 0) return { assignment: new Array(rows).fill(-1), cost: 0 };
  const transpose = rows > cols;
  const a = transpose ? cols : rows; // a <= b
  const b = transpose ? rows : cols;
  const at = (i, j) => (transpose ? cost[j][i] : cost[i][j]);

  // 1-indexed arrays, classic formulation.
  const u = new Float64Array(a + 1);
  const v = new Float64Array(b + 1);
  const p = new Int32Array(b + 1); // p[j] = row assigned to column j
  const way = new Int32Array(b + 1);
  for (let i = 1; i <= a; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(b + 1).fill(Infinity);
    const used = new Uint8Array(b + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = -1;
      for (let j = 1; j <= b; j++) {
        if (used[j]) continue;
        const cur = at(i0 - 1, j - 1) - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= b; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const rowToCol = new Array(a).fill(-1);
  for (let j = 1; j <= b; j++) if (p[j] > 0) rowToCol[p[j] - 1] = j - 1;

  let assignment;
  if (!transpose) {
    assignment = rowToCol;
  } else {
    assignment = new Array(rows).fill(-1);
    rowToCol.forEach((r, c) => {
      if (r >= 0) assignment[r] = c;
    });
  }
  let total = 0;
  assignment.forEach((j, i) => {
    if (j >= 0) total += cost[i][j];
  });
  return { assignment, cost: total };
}

/**
 * Match rows to columns, leaving a pair unmatched when its cost exceeds `maxCost`.
 * Implemented by adding one dummy column per row and one dummy row per column at cost `maxCost`.
 */
export function matchWithThreshold(cost, maxCost) {
  const n = cost.length;
  const m = n ? cost[0].length : 0;
  if (n === 0 || m === 0) return { pairs: [], unmatchedRows: [...Array(n).keys()], unmatchedCols: [...Array(m).keys()] };
  const size = n + m;
  const big = [];
  for (let i = 0; i < size; i++) {
    const row = new Array(size);
    for (let j = 0; j < size; j++) {
      if (i < n && j < m) row[j] = Math.min(cost[i][j], 2 * maxCost + 1);
      else if (i < n && j >= m) row[j] = j - m === i ? maxCost : 1e9;
      else if (i >= n && j < m) row[j] = i - n === j ? maxCost : 1e9;
      else row[j] = 0;
    }
    big.push(row);
  }
  const { assignment } = solveAssignment(big);
  const pairs = [];
  const unmatchedRows = [];
  const usedCols = new Set();
  for (let i = 0; i < n; i++) {
    const j = assignment[i];
    if (j < m && cost[i][j] <= maxCost) {
      pairs.push([i, j]);
      usedCols.add(j);
    } else unmatchedRows.push(i);
  }
  const unmatchedCols = [];
  for (let j = 0; j < m; j++) if (!usedCols.has(j)) unmatchedCols.push(j);
  return { pairs, unmatchedRows, unmatchedCols };
}
