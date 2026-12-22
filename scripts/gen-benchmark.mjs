// Writes src/generated/benchmark.js for the Proof view, straight from the benchmark's own per-case output
// (bench/results/<run>/cases.jsonl). Which run is v1 / v2 / v3 is read from the saved evidence files, and
// test/benchmark-summary.test.js checks every headline number against those files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

const RUNS = [
  { id: 'v1', evidence: 'docs/evidence/benchmark-v1-preregistered.txt', subset: ['checkout', 'inbox'], title: 'Pre-registered, held-out screens', note: 'Engine frozen and hashed before the run; checkout and inbox were never seen during development.', unbiased: true },
  { id: 'v2', evidence: 'docs/evidence/benchmark-v2.txt', subset: ['profile'], title: 'Fresh held-out screen', note: 'Profile was written after the v2 engine was frozen.', unbiased: true },
  { id: 'v4.2', evidence: 'docs/evidence/benchmark-v4.2.txt', subset: null, title: 'Engine v4.2 (current), all six screens (post-hoc)', note: 'Every screen had been seen by then. Six planted radius changes render exactly like the design (CSS scales an oversized radius down); they are listed in the evidence file and not counted.', unbiased: false },
];

const FAMILY_LABEL = { spacing: 'Spacing', 'font-size': 'Font size', 'font-weight': 'Font weight', color: 'Text colour', background: 'Background', radius: 'Corner radius', height: 'Height', remove: 'Missing element', text: 'Changed text' };

function stats(cases) {
  const n = cases.length;
  const k = cases.filter((c) => c.detected).length;
  const [lo, hi] = wilson(k, n);
  const pct = (x) => Math.round((x / n) * 1000) / 10;
  return {
    n,
    detected: pct(k),
    ci: [Math.round(lo * 100), Math.round(hi * 100)],
    valueCorrect: pct(cases.filter((c) => c.valueCorrect).length),
    falsePerCase: Math.round((cases.reduce((a, c) => a + c.falseFindings, 0) / n) * 100) / 100,
    pixelDesign: pct(cases.filter((c) => c.pixelA?.flagged).length),
    pixelBuild: pct(cases.filter((c) => c.pixelB?.flagged).length),
  };
}

export function benchmarkSummary() {
  return RUNS.map((run) => {
    const text = fs.readFileSync(path.join(root, run.evidence), 'utf8');
    const dir = text.match(/Results: (bench\/results\/[^/\s]+)\//)[1];
    const cases = fs
      .readFileSync(path.join(root, dir, 'cases.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .filter((c) => !c.invisible) // planted changes that render identically (recorded from v4.2 on), not counted
      .filter((c) => !run.subset || run.subset.includes(c.screen));
    const families = [...new Set(cases.map((c) => c.family))].map((f) => ({ family: f, label: FAMILY_LABEL[f] || f, ...stats(cases.filter((c) => c.family === f)) }));
    return {
      ...run,
      results: dir,
      screens: [...new Set(cases.map((c) => c.screen))],
      all: stats(cases),
      families,
      misses: cases.filter((c) => !c.detected).map((c) => ({ target: c.target, size: c.size, injected: c.injected })),
      falses: cases.filter((c) => c.falseFindings > 0).map((c) => ({ target: c.target, size: c.size, detail: c.falseDetail })),
    };
  });
}

/** Independent cross-checks, parsed from their saved evidence files. */
export function crossChecks() {
  const cc = fs.readFileSync(path.join(root, 'docs/evidence/crosscheck.txt'), 'utf8');
  const inj = fs.readFileSync(path.join(root, 'docs/evidence/injected-colours-crosscheck.txt'), 'utf8');
  const de = cc.match(/colour pairs: (\d+), max \|dE2000 - colour-science\| = ([\d.e+-]+)/);
  const mat = cc.match(/matrices: (\d+) \(([^)]+)\), max \|total cost - scipy\| = ([\d.e+-]+)/);
  const ic = inj.match(/Injected colours in the v1 benchmark: (\d+)\. .* max abs difference (\d+\.\d+)/);
  return [
    { what: 'CIEDE2000 colour difference', against: 'colour-science (Python)', n: `${de[1]} colour pairs`, result: `max difference ${Number(de[2]).toExponential(1)}`, evidence: 'docs/evidence/crosscheck.txt' },
    { what: 'Element matching (Hungarian assignment)', against: 'scipy linear_sum_assignment', n: `${mat[1]} cost matrices, ${mat[2]}`, result: `max difference ${Number(mat[3]).toExponential(1)}`, evidence: 'docs/evidence/crosscheck.txt' },
    { what: 'Colour shifts injected by the benchmark', against: 'colour-science (Python)', n: `${ic[1]} colours`, result: `max ΔE difference ${ic[2]}`, evidence: 'docs/evidence/injected-colours-crosscheck.txt' },
  ];
}

/** The tamper lab's several-mistakes-at-once result, from its evidence file. */
export function labResult() {
  const file = 'docs/evidence/lab-mystery-v4.2.txt';
  const t = fs.readFileSync(path.join(root, file), 'utf8');
  const m = t.match(/ALL: caught (\d+) of (\d+)/);
  return { caught: Number(m[1]), total: Number(m[2]), evidence: file };
}

export function benchmarkModuleText() {
  return `// Generated by scripts/gen-benchmark.mjs from bench/results and docs/evidence — do not edit.\nexport const BENCHMARK = ${JSON.stringify(benchmarkSummary())};\nexport const CROSSCHECKS = ${JSON.stringify(crossChecks())};\nexport const LAB = ${JSON.stringify(labResult())};\n`;
}

if (process.argv[1] && process.argv[1].endsWith('gen-benchmark.mjs')) {
  fs.mkdirSync(path.join(root, 'src/generated'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/generated/benchmark.js'), benchmarkModuleText());
  for (const r of benchmarkSummary()) console.log(`${r.id}: ${r.all.n} cases, ${r.all.detected}% detected [${r.all.ci.join('–')}%], pixel diff vs design ${r.all.pixelDesign}%`);
}
