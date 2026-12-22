// Pre-registered benchmark (docs/PREREG.md). Injects every target at every size on all five sample screens,
// runs Press Check and two pixel-diff baselines, and writes per-case records plus a summary.
// Usage: node bench/run-benchmark.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { launch } from './browser.mjs';
import { serve } from './serve.mjs';
import { capturePage } from '../cli/capture.mjs';
import { check } from '../src/core/index.js';
import { shiftToDeltaE } from './colorshift.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const DEV = ['sign-in', 'pricing', 'settings'];
const HELD = ['checkout', 'inbox', 'profile'];
const FRESH = ['profile']; // written after docs/PREREG-v2.md
// --designs <folder> under bench/ swaps the design side only, e.g. "--designs figma-real" (layouts measured by
// Figma itself, docs/RESULTS.md). The planted changes and the scoring stay the same.
const argv = process.argv.slice(2);
const di = argv.indexOf('--designs');
const DESIGNS = di >= 0 ? argv.splice(di, 2)[1] : 'designs';
const ONLY = argv;
const SCREENS = ONLY.length ? ONLY : [...DEV, ...HELD].filter((n) => fs.existsSync(path.join(here, 'screens', `${n}.targets.json`)));
if (ONLY.some((s) => HELD.includes(s))) throw new Error('Held-out screens only run in the full benchmark.');

// ---- 1. Frozen-engine check ----
function driftAgainst(file) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const frozen = [...text.matchAll(/^([0-9a-f]{64})\s+(\S+)$/gm)].map((m) => ({ hash: m[1], file: m[2] }));
  return frozen.filter(({ hash, file: f }) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f))).digest('hex') !== hash);
}
const d1 = driftAgainst('docs/PREREG.md');
const d2 = fs.existsSync(path.join(root, 'docs/PREREG-v2.md')) ? driftAgainst('docs/PREREG-v2.md') : [{ file: 'none' }];
const d3 = fs.existsSync(path.join(root, 'docs/PREREG-v3.md')) ? driftAgainst('docs/PREREG-v3.md') : [{ file: 'none' }];
const d4 = fs.existsSync(path.join(root, 'docs/PREREG-v4.md')) ? driftAgainst('docs/PREREG-v4.md') : [{ file: 'none' }];
const d41 = driftAgainst('docs/CAPTURE-v4.1.md');
const d42 = fs.existsSync(path.join(root, 'docs/CHANGE-v4.2.md')) ? driftAgainst('docs/CHANGE-v4.2.md') : [{ file: 'none' }];
const ENGINE = !d1.length ? 'v1' : !d2.length ? 'v2' : !d3.length ? 'v3' : !d4.length ? 'v4' : !d41.length ? 'v4.1' : !d42.length ? 'v4.2' : 'unregistered';
const label = ENGINE === 'v1'
  ? 'PRE-REGISTERED v1 (engine hashes match docs/PREREG.md)'
  : ENGINE === 'v2'
    ? 'ENGINE v2 (hashes match docs/PREREG-v2.md): POST-HOC on sign-in, pricing, settings, checkout, inbox; UNBIASED only on the fresh held-out screen "profile"'
    : ENGINE === 'v3'
      ? 'ENGINE v3 (hashes match docs/PREREG-v3.md): POST-HOC on every screen; shows the v3 change cost no detections'
      : ENGINE === 'v4'
        ? 'ENGINE v4 (hashes match docs/PREREG-v4.md): POST-HOC on every screen; shows the v4 root-cause change cost no detections'
      : ENGINE === 'v4.1'
        ? 'ENGINE v4.1 (capture changes only, docs/CAPTURE-v4.1.md), POST-HOC on every screen'
        : ENGINE === 'v4.2'
          ? 'ENGINE v4.2 (bug-hunt fixes, docs/CHANGE-v4.2.md), POST-HOC on every screen; planted changes that render identically are listed, not counted'
          : `UNREGISTERED ENGINE (changed vs v4.2: ${d42.map((d) => d.file).join(', ')})`;

const SIZES = {
  spacing: [2, 4, 8],
  'font-size': [1, 2, 4],
  radius: [2, 4, 8],
  height: [3, 6, 10],
  color: [3, 6, 12],
  background: [3, 6, 12],
};
const ACCEPT = {
  spacing: (d) => ['spacing', 'size', 'position'].includes(d.kind),
  'font-size': (d) => d.property === 'font-size',
  'font-weight': (d) => d.property === 'font-weight',
  color: (d) => d.property === 'color',
  background: (d) => d.property === 'background' || d.property === 'divider-color',
  radius: (d) => d.property === 'radius',
  height: (d) => d.property === 'height',
  remove: (d) => d.kind === 'missing',
  text: (d) => d.property === 'text',
};

function weights(base) {
  const c = [...new Set([base + 100, base + 200, base + 300].map((w) => Math.min(700, w)))].filter((w) => w !== base);
  return c.length ? c : [400, 500, 600];
}

function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

const decode = (buf) => PNG.sync.read(buf);
function pixelDiff(a, b) {
  const w = Math.min(a.width, b.width);
  const h = Math.min(a.height, b.height);
  const crop = (img) => {
    if (img.width === w && img.height === h) return img.data;
    const out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) img.data.copy(out, y * w * 4, y * img.width * 4, y * img.width * 4 + w * 4);
    return out;
  };
  const diff = Buffer.alloc(w * h * 4);
  const n = pixelmatch(crop(a), crop(b), diff, w, h, { threshold: 0.1 });
  return { n, diff, w, h };
}
function diffInside({ diff, w, h }, rects, pad = 8) {
  let count = 0;
  for (const r of rects) {
    const x0 = Math.max(0, Math.floor(r.x - pad));
    const y0 = Math.max(0, Math.floor(r.y - pad));
    const x1 = Math.min(w, Math.ceil(r.x + r.w + pad));
    const y1 = Math.min(h, Math.ceil(r.y + r.h + pad));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (diff[(y * w + x) * 4] === 255 && diff[(y * w + x) * 4 + 1] === 0) count++;
  }
  return count;
}

const involvedIds = (d) => new Set([d.designId, ...(d.relation?.involved || []), d.relation?.container].filter(Boolean));

const srv = await serve(here);
const browser = await launch();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.join(here, 'results', stamp);
fs.mkdirSync(outDir, { recursive: true });
const casesOut = fs.createWriteStream(path.join(outDir, 'cases.jsonl'));
const colourChecks = [];
const clean = {};
const cases = [];

async function openScreen(name, height) {
  const page = await browser.newPage({ viewport: { width: 960, height }, deviceScaleFactor: 1 });
  await page.goto(`${srv.origin}/screens/${name}.html`, { waitUntil: 'networkidle' });
  return page;
}
async function shoot(page, height) {
  return page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 960, height } });
}

// ---- 2. Clean runs (and threshold T from the development screens) ----
for (const name of SCREENS) {
  const figma = JSON.parse(fs.readFileSync(path.join(here, DESIGNS, `${name}.figma.json`), 'utf8'));
  const H = Object.values(figma.nodes)[0].document.absoluteBoundingBox.height;
  const page = await openScreen(name, H);
  const { capture } = await capturePage(page, { width: 960, height: H, screenshot: false });
  const png = await shoot(page, H);
  await page.close();
  const r = check(figma, capture);
  const designPng = decode(fs.readFileSync(path.join(here, 'designs', `${name}.design.png`)));
  const cleanPng = decode(png);
  clean[name] = { figma, H, capture, result: r, png: cleanPng, designPng, diffA: pixelDiff(designPng, cleanPng).n, sigs: new Set(r.deviations.map((d) => d.signature)) };
  fs.writeFileSync(path.join(outDir, `${name}.clean.result.json`), JSON.stringify(r, null, 1));
}
const T = Math.round(1.25 * Math.max(...DEV.filter((n) => clean[n]).map((n) => clean[n].diffA)));

// ---- 3. Injected cases ----
for (const name of SCREENS) {
  const C = clean[name];
  const { targets, heldOut } = JSON.parse(fs.readFileSync(path.join(here, 'screens', `${name}.targets.json`), 'utf8'));
  const buildBox = new Map(C.capture.elements.map((e) => [e.id, e.box]));
  for (const t of targets) {
    const page0 = await openScreen(name, C.H);
    const info = await page0.evaluate(({ sel, prop }) => {
      const els = [...document.querySelectorAll(sel)];
      return {
        count: els.length,
        rects: els.map((e) => {
          const r = e.getBoundingClientRect();
          return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
        }),
        base: els[0] && prop ? getComputedStyle(els[0])[prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] : null,
        text: els[0] ? els[0].textContent.trim() : null,
      };
    }, { sel: t.selector, prop: t.prop });
    await page0.close();
    if (!info.count) throw new Error(`Target ${t.id} matches nothing`);
    // Design elements whose clean match lies inside a target element.
    const inside = (b) => info.rects.some((r) => b.x >= r.x - 1 && b.y >= r.y - 1 && b.x + b.w <= r.x + r.w + 1 && b.y + b.h <= r.y + r.h + 1);
    const targetSet = new Set(C.result.matches.filter((m) => buildBox.get(m.build) && inside(buildBox.get(m.build))).map((m) => m.design));

    const variants = [];
    const num = parseFloat(info.base);
    if (t.family === 'spacing' || t.family === 'font-size' || t.family === 'radius' || t.family === 'height') {
      // A radius larger than half the element renders exactly like half of it (CSS scales oversized radii
      // down), so such a plant changes nothing on screen. Engines from v4.2 on compare rendered radii; these
      // plants are recorded but not counted. Earlier engines compared the written value. (v4.2)
      const r0 = info.rects[0];
      const half = r0 ? Math.min(r0.w, r0.h) / 2 : Infinity;
      const invisible = (s) => t.family === 'radius' && Math.abs(Math.min(num + s, half) - Math.min(num, half)) < 0.5;
      for (const s of SIZES[t.family]) variants.push({ size: s, expectDelta: s, invisible: invisible(s), css: `${t.selector}{${t.prop}:${num + s}px !important}` });
    } else if (t.family === 'font-weight') {
      for (const w of weights(parseInt(info.base, 10))) variants.push({ size: w - parseInt(info.base, 10), expectDelta: w - parseInt(info.base, 10), css: `${t.selector}{font-weight:${w} !important}` });
    } else if (t.family === 'color' || t.family === 'background') {
      for (const s of SIZES[t.family]) {
        const shifted = shiftToDeltaE(info.base, s);
        colourChecks.push({ id: `${t.id}#${s}`, original: shifted.original, injected: shifted.hex, deltaE: shifted.deltaE });
        variants.push({ size: s, expectDelta: shifted.deltaE, css: `${t.selector}{${t.prop}:${shifted.css} !important}` });
      }
    } else if (t.family === 'remove') {
      variants.push({ size: 0, css: `${t.selector}{display:none !important}` });
    } else if (t.family === 'text') {
      variants.push({ size: 0, js: true });
    }

    for (const v of variants) {
      const page = await openScreen(name, C.H);
      if (v.js) {
        await page.evaluate((sel) => {
          const el = document.querySelector(sel);
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let last = null;
          for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.trim()) last = n;
          const words = last.textContent.trimEnd().split(' ');
          words[words.length - 1] = words.length > 1 ? 'today' : `${words[0]}s`;
          last.textContent = words.join(' ');
        }, t.selector);
      }
      const { capture } = await capturePage(page, { width: 960, height: C.H, css: v.css, screenshot: false });
      const png = decode(await shoot(page, C.H));
      await page.close();
      const r = check(C.figma, capture);
      const main = r.deviations.filter((d) => !d.consequenceOf && !C.sigs.has(d.signature));
      const hits = main.filter((d) => [...involvedIds(d)].some((id) => targetSet.has(id)));
      const detected = hits.filter((d) => ACCEPT[t.family](d));
      const falseFindings = main.filter((d) => ![...involvedIds(d)].some((id) => targetSet.has(id)));
      let valueCorrect = detected.length > 0;
      if (detected.length && v.expectDelta != null) {
        valueCorrect = detected.some((d) => {
          if (t.family === 'color' || t.family === 'background') return Math.abs((d.delta ?? 0) - v.expectDelta) <= 0.5;
          if (t.family === 'font-size' || t.family === 'font-weight') return d.delta === v.expectDelta;
          return Math.abs(Math.abs(d.delta ?? 0) - v.expectDelta) <= 1;
        });
      }
      const dA = pixelDiff(C.designPng, png);
      const dB = pixelDiff(C.png, png);
      const rec = {
        screen: name,
        heldOut,
        target: t.id,
        family: t.family,
        size: v.size,
        injected: v.css || 'text change',
        detected: detected.length > 0,
        valueCorrect,
        findings: main.length,
        targetFindings: hits.length,
        falseFindings: falseFindings.length,
        falseDetail: falseFindings.map((d) => d.message),
        detectedDetail: detected.map((d) => `${d.property}: ${d.message}`),
        fidelity: r.fidelity,
        ...(v.invisible ? { invisible: true } : {}),
        pixelA: { diff: dA.n, flagged: dA.n > T, localised: diffInside(dA, info.rects) >= 10 },
        pixelB: { diff: dB.n, flagged: dB.n > 0, localised: diffInside(dB, info.rects) >= 10 },
      };
      cases.push(rec);
      casesOut.write(`${JSON.stringify(rec)}\n`);
    }
  }
}
casesOut.end();
// Plants that render identically are kept in cases.jsonl (with invisible: true) but not counted below.
const invisibleCases = cases.filter((c) => c.invisible);
for (let i = cases.length - 1; i >= 0; i--) if (cases[i].invisible) cases.splice(i, 1);
await browser.close();
await srv.close();
fs.writeFileSync(path.join(outDir, 'injected-colours.json'), JSON.stringify(colourChecks, null, 1));

// ---- 4. Summary ----
const pct = (k, n) => (n ? `${((100 * k) / n).toFixed(1)}%` : '—');
const ci = (k, n) => {
  const [a, b] = wilson(k, n);
  return n ? `[${(100 * a).toFixed(0)}–${(100 * b).toFixed(0)}%]` : '';
};
const lines = [];
const P = (s = '') => lines.push(s);
P(`Press Check benchmark — ${new Date().toISOString()}`);
P(`Run label: ${label}`);
P(`Command: node bench/run-benchmark.mjs${DESIGNS === "designs" ? "" : ` --designs ${DESIGNS}`}   Results: bench/results/${stamp}/`);
P(`Browser: Chromium (Playwright), viewport 960 px, DPR 1, bundled Inter. Pixel-diff threshold T (rule A) = ${T} px.`);
P();
P('Clean builds (no injection):');
for (const n of SCREENS) {
  const r = clean[n].result;
  P(`  ${n.padEnd(9)} ${FRESH.includes(n) ? 'FRESH   ' : HELD.includes(n) ? 'HELD-OUT' : 'dev     '}  fidelity ${r.fidelity}%  findings ${r.deviations.filter((d) => !d.consequenceOf).length}  matched ${r.stats.matched}/${r.stats.designElements}  relations ${r.stats.relations}  pixelA diff ${clean[n].diffA}${clean[n].diffA > T ? ' (FLAGGED)' : ''}`);
  for (const d of r.deviations.filter((x) => !x.consequenceOf)) P(`      - [${d.severity}] ${d.message}`);
}
P();
function table(title, filter) {
  const sel = cases.filter(filter);
  P(`${title} — ${sel.length} cases`);
  P('  family        n   detected            value correct   false/case   pixel A flagged  pixel A localised  pixel B flagged');
  const fams = [...new Set(sel.map((c) => c.family))];
  const row = (lab, cs) => {
    const n = cs.length;
    const k = cs.filter((c) => c.detected).length;
    const v = cs.filter((c) => c.valueCorrect).length;
    const ff = cs.reduce((a, c) => a + c.falseFindings, 0) / (n || 1);
    P(`  ${lab.padEnd(12)} ${String(n).padStart(3)}   ${pct(k, n).padStart(6)} ${ci(k, n).padEnd(11)}  ${pct(v, n).padStart(6)}          ${ff.toFixed(2).padStart(5)}        ${pct(cs.filter((c) => c.pixelA.flagged).length, n).padStart(6)}           ${pct(cs.filter((c) => c.pixelA.localised).length, n).padStart(6)}          ${pct(cs.filter((c) => c.pixelB.flagged).length, n).padStart(6)}`);
  };
  for (const f of fams) row(f, sel.filter((c) => c.family === f));
  row('ALL', sel);
  P();
}
const LATER = /^v(2|3|4)(\.\d+)?$/.test(ENGINE); // engines frozen after v1, for which "profile" was the fresh screen
if (LATER) table('FRESH HELD-OUT screen for engine v2 (profile) — the unbiased v2 result', (c) => FRESH.includes(c.screen));
table(ENGINE === 'v2' ? 'v1 held-out screens (checkout, inbox) — seen after v1, so POST-HOC for v2' : 'HELD-OUT screens (checkout, inbox)', (c) => c.heldOut && !FRESH.includes(c.screen));
table('Development screens (sign-in, pricing, settings) — optimistic, used during development', (c) => !c.heldOut);
const gateScreens = LATER ? FRESH : HELD.filter((n) => !FRESH.includes(n));
const gate = cases.filter((c) => gateScreens.includes(c.screen) && ['spacing', 'color', 'font-size', 'font-weight'].includes(c.family));
const gateRecall = gate.length ? gate.filter((c) => c.detected).length / gate.length : NaN;
const heldClean = gateScreens.filter((n) => clean[n]).map((n) => clean[n].result.deviations.filter((d) => !d.consequenceOf).length);
P(`Kill gate (${gateScreens.join(', ')}): recall on spacing+colour+type = ${(100 * gateRecall).toFixed(1)}% ${ci(gate.filter((c) => c.detected).length, gate.length)} (need ≥ 80%); clean-screen findings = ${heldClean.join(', ')} (need ≤ 2 each) → ${gateRecall >= 0.8 && heldClean.every((x) => x <= 2) ? 'PASS' : 'FAIL'}`);
P();
if (invisibleCases.length) {
  P(`Planted changes that render identically (radius beyond half the element, scaled down by CSS) — ${invisibleCases.length}, not counted above:`);
  for (const c of invisibleCases) P(`  ${c.heldOut ? 'HELD' : 'dev '} ${c.target} size ${c.size}: ${c.injected} -> ${c.detected ? 'reported' : 'not reported'}`);
  P();
}
P('Missed cases:');
for (const c of cases.filter((x) => !x.detected)) P(`  ${c.heldOut ? 'HELD' : 'dev '} ${c.target} size ${c.size}: ${c.injected}`);
P();
P('Cases with false findings:');
for (const c of cases.filter((x) => x.falseFindings > 0)) P(`  ${c.heldOut ? 'HELD' : 'dev '} ${c.target} size ${c.size}: ${c.falseDetail.join(' | ')}`);
P();
P('Detected but wrong value:');
for (const c of cases.filter((x) => x.detected && !x.valueCorrect)) P(`  ${c.heldOut ? 'HELD' : 'dev '} ${c.target} size ${c.size}: ${c.detectedDetail.join(' | ')}`);
const text = lines.join('\n');
fs.writeFileSync(path.join(outDir, 'summary.txt'), text);
console.log(text);
console.log(`\nWrote ${path.relative(root, outDir)}`);
