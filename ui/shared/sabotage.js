// "Mystery sabotage" for the tamper lab: the same mistake families, sizes and success rules as the
// benchmark harness (bench/run-benchmark.mjs: SIZES, ACCEPT, weights, involvedIds), applied in the browser.
import { shiftToDeltaE } from '../../bench/colorshift.mjs';

export const SIZES = { spacing: [2, 4, 8], 'font-size': [1, 2, 4], radius: [2, 4, 8], height: [3, 6, 10], color: [3, 6, 12], background: [3, 6, 12] };
export const ACCEPT = {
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
export const involvedIds = (d) => new Set([d.designId, ...(d.relation?.involved || []), d.relation?.container].filter(Boolean));
const weights = (base) => {
  const c = [...new Set([base + 100, base + 200, base + 300].map((w) => Math.min(700, w)))].filter((w) => w !== base);
  return c.length ? c : [400, 500, 600];
};
const camel = (p) => p.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];

/** Build one concrete mistake for a benchmark target, from the element's current computed style. */
export function variantFor(t, doc, rnd = Math.random) {
  const el = doc.querySelector(t.selector);
  if (!el) return null;
  const base = t.prop ? doc.defaultView.getComputedStyle(el)[camel(t.prop)] : null;
  const num = parseFloat(base);
  if (['spacing', 'font-size', 'radius', 'height'].includes(t.family)) {
    const s = pick(SIZES[t.family], rnd);
    return { ...t, size: s, css: `${t.selector}{${t.prop}:${num + s}px !important}`, describe: `${t.prop} ${num}px → ${num + s}px` };
  }
  if (t.family === 'font-weight') {
    const b = parseInt(base, 10);
    const w = pick(weights(b), rnd);
    return { ...t, size: w - b, css: `${t.selector}{font-weight:${w} !important}`, describe: `font-weight ${b} → ${w}` };
  }
  if (t.family === 'color' || t.family === 'background') {
    const s = pick(SIZES[t.family], rnd);
    const shifted = shiftToDeltaE(base, s);
    return { ...t, size: s, css: `${t.selector}{${t.prop}:${shifted.css} !important}`, describe: `${t.prop} ${shifted.original} → ${shifted.hex} (ΔE ${shifted.deltaE.toFixed(1)})` };
  }
  if (t.family === 'remove') return { ...t, size: 0, css: `${t.selector}{display:none !important}`, describe: 'hidden (display: none)' };
  if (t.family === 'text') return { ...t, size: 0, text: true, describe: 'last word of the text changed' };
  return null;
}

/** The benchmark's text change: replace the last word of the element's last text node. */
export function applyTextChange(doc, selector) {
  const el = doc.querySelector(selector);
  const walker = doc.createTreeWalker(el, 4 /* SHOW_TEXT */);
  let last = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.trim()) last = n;
  if (!last) return null;
  const before = last.textContent;
  const words = before.trimEnd().split(' ');
  words[words.length - 1] = words.length > 1 ? 'today' : `${words[0]}s`;
  last.textContent = words.join(' ');
  return () => (last.textContent = before);
}

/** Pick `n` targets on different elements and families. */
export function chooseTargets(targets, n, rnd = Math.random) {
  const pool = [...targets];
  const out = [];
  while (out.length < n && pool.length) {
    const t = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    if (out.some((o) => o.selector === t.selector || o.family === t.family)) continue;
    out.push(t);
  }
  return out;
}

// A spacing mistake can show up as a size or position finding too, but its own kind is the better match.
const OWN = {
  spacing: (d, v) => d.kind === 'spacing' && (!/^(column|row)-gap$/.test(v.prop || '') || d.property === (v.prop === 'column-gap' ? 'gap-h' : 'gap-v')),
  background: (d) => d.property === 'background',
};

/**
 * Judge the planted mistakes the way the benchmark does (a new root finding of the right kind on the target),
 * and count each finding for one mistake only: with several planted at once, one finding must not score twice.
 * Picks the pairing that catches the most mistakes, then the one with the most findings of the mistake's own kind.
 */
export function judgeAll(variants, { baselineSigs, result, sets }) {
  const main = result.deviations.filter((d) => !d.consequenceOf && !baselineSigs.has(d.signature));
  const options = variants.map((v) => main.filter((d) => ACCEPT[v.family](d) && [...involvedIds(d)].some((id) => sets[v.id].has(id))));
  const own = (v, d) => (OWN[v.family] ? OWN[v.family](d, v) : true);
  let best = { score: -1, by: [] };
  const walk = (i, used, by, score) => {
    if (i === variants.length) {
      if (score > best.score) best = { score, by: [...by] };
      return;
    }
    for (const d of options[i]) if (!used.has(d)) walk(i + 1, new Set(used).add(d), [...by, d], score + 100 + (own(variants[i], d) ? 1 : 0));
    walk(i + 1, used, [...by, null], score);
  };
  walk(0, new Set(), [], 0);
  return best.by.map((d) => ({ caught: !!d, by: d }));
}
