// Compare a design element list with a build element list: align, match, diff, explain, score.
import { colorDistance, over, toHex } from './color.js';
import { matchWithThreshold } from './hungarian.js';
import { area, bottom, centerX, centerY, designRelations, dropInvisible, edges, iou, measure, right } from './structure.js';
import { treeRelations, measureTree, itemGeom, textRenderingShift, TEXT_RENDERING_LIMIT, RELATION_LABEL, CSS_HINT } from './relations.js';

export const DEFAULT_TOLERANCES = {
  spacing: 1, // px, a relation must differ by more than this
  size: 2, // px
  position: 2, // px (only for elements with no spacing relation)
  fontSize: 0.5,
  lineHeight: 1,
  letterSpacing: 0.25,
  colorDeltaE: 2,
  radius: 1,
  strokeWidth: 0.5,
  opacity: 0.05,
};

const SEVERITY_WEIGHT = { blocking: 1, noticeable: 0.5, cosmetic: 0.2 };

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * Corner radii as rendered, per corner [top-left, top-right, bottom-right, bottom-left], horizontal (x) and
 * vertical (y). CSS resolves a percentage against the width for x and the height for y, so 50% on a wide
 * chip draws elliptical corners; Figma corners are circular (ry omitted: y = x). Radii that don't fit are
 * scaled down by one factor for every corner, as browsers and Figma do, so 9999px on a 40px-high pill
 * renders like 20px and is compared like 20px. (v4.2)
 */
export function usedRadii(r, box, ry) {
  if (!Array.isArray(r) || !box) return null;
  const X = r.map((v) => Math.max(0, Number(v) || 0));
  const Y = Array.isArray(ry) && ry.length === 4 ? ry.map((v) => Math.max(0, Number(v) || 0)) : X;
  const fit = (side, a, b) => (a + b > 0 ? side / (a + b) : Infinity);
  const f = Math.min(1, fit(box.w, X[0], X[1]), fit(box.w, X[3], X[2]), fit(box.h, Y[0], Y[3]), fit(box.h, Y[1], Y[2]));
  const scale = (v) => Math.round(v * f * 100) / 100;
  return { x: X.map(scale), y: Y.map(scale) };
}

/** Every corner as round as the box allows (a pill or a circle): the same shape at any size. */
export function fullyRounded(u, box) {
  if (!u || !box) return false;
  const half = Math.min(box.w, box.h) / 2;
  return u.x.every((v, i) => Math.abs(v - u.y[i]) <= 0.5 && v >= half - 0.5);
}
const lower = (s) => norm(s).toLowerCase();

export function dice(a, b) {
  a = lower(a);
  b = lower(b);
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const grams = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2);
    grams.set(g, (grams.get(g) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const n = grams.get(g) || 0;
    if (n > 0) {
      grams.set(g, n - 1);
      hits++;
    }
  }
  return (2 * hits) / (a.length - 1 + (b.length - 1));
}

const median = (xs) => {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function anchorX(el, align) {
  const b = el.box;
  if (align === 'center') return centerX(b);
  if (align === 'right') return right(b);
  return b.x;
}

/** Translation that best overlays the build on the design, from texts that occur exactly once on each side. */
export function estimateAlignment(design, build) {
  const count = (els) => {
    const m = new Map();
    for (const e of els) if (e.kind === 'text') m.set(lower(e.text), (m.get(lower(e.text)) || 0) + 1);
    return m;
  };
  const dc = count(design);
  const bc = count(build);
  const dxs = [];
  const dys = [];
  for (const d of design) {
    if (d.kind !== 'text' || dc.get(lower(d.text)) !== 1 || bc.get(lower(d.text)) !== 1) continue;
    const b = build.find((e) => e.kind === 'text' && lower(e.text) === lower(d.text));
    const align = d.hug ? 'left' : d.align;
    dxs.push(anchorX(b, align) - anchorX(d, align));
    dys.push(b.box.y - d.box.y);
  }
  return { dx: median(dxs), dy: median(dys), anchors: dxs.length };
}

const shift = (box, dx, dy) => ({ x: box.x - dx, y: box.y - dy, w: box.w, h: box.h });

function matchKind(kind, design, build, al) {
  const D = design.filter((e) => e.kind === kind && !e.root);
  const B = build.filter((e) => e.kind === kind && !e.root);
  if (!D.length || !B.length) return { pairs: [], unD: D, unB: B };
  const cost = D.map((d) =>
    B.map((b) => {
      const bb = shift(b.box, al.dx, al.dy);
      if (kind === 'text') {
        const align = d.hug ? 'left' : d.align;
        const dist = Math.hypot(anchorX({ box: bb }, align) - anchorX(d, align), bb.y - d.box.y);
        return 0.55 * (1 - dice(d.text, b.text)) + 0.45 * Math.min(1, dist / 160);
      }
      const dist = Math.hypot(centerX(bb) - centerX(d.box), centerY(bb) - centerY(d.box));
      // Grow both boxes by 2px before IoU so thin elements (1px dividers) still overlap after a 1px shift.
      const grow = (b) => ({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 });
      const ar = Math.abs(Math.log((area(grow(bb)) + 1) / (area(grow(d.box)) + 1)));
      let c = 0.45 * (1 - iou(grow(d.box), grow(bb))) + 0.25 * Math.min(1, dist / 120) + 0.2 * Math.min(1, ar / 1.5);
      if (kind === 'box') {
        const de = d.fill && b.fill ? colorDistance(d.fill, b.fill, d.backdrop) : d.fill || b.fill ? 25 : 0;
        c += 0.1 * Math.min(1, de / 25);
        if (!!d.divider !== !!b.divider) c += 0.05;
      }
      return c;
    }),
  );
  const maxCost = kind === 'text' ? 0.62 : 0.6;
  const { pairs, unmatchedRows, unmatchedCols } = matchWithThreshold(cost, maxCost);
  return { pairs: pairs.map(([i, j]) => [D[i], B[j]]), unD: unmatchedRows.map((i) => D[i]), unB: unmatchedCols.map((j) => B[j]) };
}

function sev(kind, absDelta) {
  switch (kind) {
    case 'spacing':
      return absDelta >= 4 ? 'blocking' : absDelta >= 2 ? 'noticeable' : 'cosmetic';
    case 'size':
      return absDelta >= 6 ? 'blocking' : 'noticeable';
    case 'color':
      return absDelta >= 5 ? 'blocking' : 'noticeable';
    case 'radius':
      return absDelta >= 4 ? 'blocking' : 'noticeable';
    case 'line-height':
      return absDelta >= 2 ? 'noticeable' : 'cosmetic';
    case 'letter-spacing':
      return absDelta >= 1 ? 'noticeable' : 'cosmetic';
    default:
      return 'noticeable';
  }
}

const fmtPx = (v) => `${Math.round(v * 10) / 10}px`;
const label = (el) => (el.kind === 'text' ? `“${el.text.length > 32 ? `${el.text.slice(0, 31)}…` : el.text}”` : el.name || el.kind);

const TOKEN_CATEGORY = {
  'font-size': { want: /font|text|type|size/, avoid: /space|gap|radius|border|shadow|line/ },
  'line-height': { want: /line|leading/, avoid: /space|radius/ },
  spacing: { want: /space|spacing|gap|inset|pad|margin/, avoid: /radius|font|line|border|shadow/ },
  radius: { want: /radius|round|corner/, avoid: /space|font/ },
  'text-color': { want: /text|fg|foreground|content|link/, avoid: null },
  background: { want: /background|bg|surface|fill|elevation/, avoid: null },
  border: { want: /border|divider|line|stroke|outline/, avoid: null },
};

/** Token names in the build whose value equals the expected value, preferring the right token family. */
export function tokensFor(tokens, expected, unit, category) {
  if (!tokens) return [];
  const want = unit === 'color' ? String(expected).toLowerCase() : `${Math.round(expected * 100) / 100}px`;
  const hits = [];
  for (const [name, raw] of Object.entries(tokens)) {
    const v = String(raw).trim().toLowerCase();
    const eq = unit === 'color' ? v === want || v === want.slice(0, 7) : v === want || (want === '0px' && v === '0');
    if (eq) hits.push(name);
  }
  const cat = TOKEN_CATEGORY[category];
  if (!cat) return hits;
  const good = hits.filter((n) => cat.want.test(n) && !(cat.avoid && cat.avoid.test(n)));
  if (good.length) return good;
  // Numbers are ambiguous across families, so never suggest a token from the wrong family.
  if (unit !== 'color') return [];
  return hits.filter((n) => !(cat.avoid && cat.avoid.test(n)));
}

const RELATION_CSS = {
  'gap-v': 'gap / margin',
  'gap-h': 'gap / margin',
  'inset-top': 'padding-top',
  'inset-bottom': 'padding-bottom',
  'inset-left': 'padding-left',
  'inset-right': 'padding-right',
  'center-x': 'text-align / justify-content',
};

const RELATION_TEXT = {
  'gap-v': (d, b) => `Space between ${label(d.A)} and ${label(d.B)}`,
  'gap-h': (d) => `Horizontal space between ${label(d.A)} and ${label(d.B)}`,
  'inset-top': (d) => `Top padding of ${label(d.C)} above ${label(d.A)}`,
  'inset-bottom': (d) => `Bottom padding of ${label(d.C)} below ${label(d.A)}`,
  'inset-left': (d) => `Left padding of ${label(d.C)} before ${label(d.A)}`,
  'inset-right': (d) => `Right padding of ${label(d.C)} after ${label(d.A)}`,
  'center-x': (d) => `Horizontal centring of ${label(d.A)} in ${label(d.C)}`,
};

/**
 * Compare design and build element documents.
 * @returns result with deviations, matches, fidelity score.
 */
/**
 * A full-page wrapper painted with the page colour (the "#root { background }" pattern) is the page
 * background, not an element: its colour becomes the page colour and it is not matched, unless the design
 * itself has a full-frame layer. (v4.2: before, it was reported as an extra element, and the page colour was
 * read from body and html only.)
 */
function absorbPageWrappers(design, build, designFrame, buildFrame) {
  const full = (e, f) => f && e.kind === 'box' && !e.root && !e.stroke && !e.gradient && e.fill && e.box.x <= 1 && e.box.y <= 1 && e.box.x + e.box.w >= f.width - 1 && e.box.y + e.box.h >= f.height - 1;
  if (design.some((e) => full(e, designFrame))) return build;
  const root = build.find((e) => e.root);
  if (!root) return build;
  const wrappers = build.filter((e) => full(e, buildFrame));
  for (const w of wrappers) root.fill = over(w.fill, root.fill || { r: 255, g: 255, b: 255, a: 1 });
  return wrappers.length ? build.filter((e) => !wrappers.includes(e)) : build;
}

export function compare(designDoc, buildDoc, options = {}) {
  const tol = { ...DEFAULT_TOLERANCES, ...(options.tolerances || {}) };
  const designEls = designDoc.elements.map((e) => ({ ...e }));
  const buildEls = absorbPageWrappers(designEls, buildDoc.elements.map((e) => ({ ...e })), designDoc.frame, buildDoc.frame);
  const design = dropInvisible(designEls);
  const build = dropInvisible(buildEls);
  const tokens = buildDoc.tokens || {};
  const al = estimateAlignment(design, build);

  const map = new Map(); // design id -> build element
  const rev = new Map(); // build id -> design element
  const dRoot = design.find((e) => e.root);
  const bRoot = build.find((e) => e.root);
  if (dRoot && bRoot) {
    map.set(dRoot.id, bRoot);
    rev.set(bRoot.id, dRoot);
  }
  const unmatchedDesign = [];
  const unmatchedBuild = [];
  for (const kind of ['text', 'box', 'graphic']) {
    const { pairs, unD, unB } = matchKind(kind, design, build, al);
    for (const [d, b] of pairs) {
      map.set(d.id, b);
      rev.set(b.id, d);
    }
    unmatchedDesign.push(...unD);
    unmatchedBuild.push(...unB);
  }
  const dById = new Map(design.map((e) => [e.id, e]));

  const deviations = [];
  // An extra build element has no design id; name it by what it is (its text, or tag and size), not by its
  // capture-order id, which shifts when an unrelated element is inserted earlier on the page. (v4.2)
  const stableBuildRef = (b) => (b.kind === 'text' ? `text:${lower(b.text).slice(0, 80)}` : `${b.kind}:${b.ref?.tag || ''}:${Math.round(b.box.w)}x${Math.round(b.box.h)}`);
  const add = (dev) => {
    const d = dev.designId ? dById.get(dev.designId) : null;
    const xb = !d && dev.kind === 'extra' && dev.buildId ? build.find((x) => x.id === dev.buildId) : null;
    const ref = d?.ref?.figmaId || dev.designId || (xb ? dev.extraRef || stableBuildRef(xb) : dev.buildId);
    const { extraRef, ...rest } = dev;
    deviations.push({
      ...rest,
      signature: `${dev.property}|${ref}|${dev.relatedRef || ''}|${dev.expectedKey ?? dev.expected}`,
      designRef: d?.ref || null,
      selector: dev.buildId ? build.find((x) => x.id === dev.buildId)?.ref?.selector || null : null,
    });
  };

  // ---- Element properties ----
  for (const d of design) {
    if (d.root) {
      // The frame's own fill is the page background. (v4.2: before, the root was skipped entirely, so a page
      // painted another colour scored 100%.)
      const b = map.get(d.id);
      if (d.fill && b?.fill) {
        const de = colorDistance(d.fill, b.fill, { r: 255, g: 255, b: 255, a: 1 });
        if (de > tol.colorDeltaE) {
          const hex = toHex(d.fill);
          const tk = tokensFor(tokens, hex, 'color', 'background');
          add({ designId: d.id, buildId: b.id, boxes: { design: d.box, build: b.box }, kind: 'color', property: 'page-background', severity: sev('color', de), expected: hex, actual: toHex(b.fill), delta: Math.round(Math.min(de, 100) * 10) / 10, unit: 'ΔE', token: tk[0] || null, message: `Page background ${toHex(b.fill)}, design ${hex} (ΔE ${de.toFixed(1)})`, fix: `background-color: ${tk[0] ? `var(${tk[0]})` : hex}` });
        }
      }
      continue;
    }
    const b = map.get(d.id);
    if (!b) continue;
    const boxes = { design: d.box, build: shift(b.box, al.dx, al.dy) };
    const base = { designId: d.id, buildId: b.id, boxes };
    if (d.kind === 'text') {
      if (norm(d.text) !== norm(b.text)) {
        add({ ...base, kind: 'text', property: 'text', severity: 'blocking', expected: d.text, actual: b.text, message: `Text differs: expected ${label(d)}, found ${label(b)}`, fix: `Change the text to “${d.text}”.` });
      }
      const fd = d.font || {};
      const fb = b.font || {};
      if (fd.family && fb.family && fd.family.toLowerCase() !== fb.family.toLowerCase()) {
        add({ ...base, kind: 'font', property: 'font-family', severity: 'blocking', expected: fd.family, actual: fb.family, message: `${label(d)} uses ${fb.family}, design uses ${fd.family}`, fix: `font-family: "${fd.family}"` });
      }
      if (fd.size != null && fb.size != null && Math.abs(fd.size - fb.size) > tol.fontSize) {
        const tk = tokensFor(tokens, fd.size, 'px', 'font-size');
        add({ ...base, kind: 'font', property: 'font-size', severity: 'blocking', expected: fd.size, actual: fb.size, delta: fb.size - fd.size, unit: 'px', token: tk[0] || null, message: `${label(d)} font size ${fmtPx(fb.size)}, design ${fmtPx(fd.size)}`, fix: `font-size: ${tk[0] ? `var(${tk[0]})` : fmtPx(fd.size)}` });
      }
      if (fd.weight != null && fb.weight != null && fd.weight !== fb.weight) {
        add({ ...base, kind: 'font', property: 'font-weight', severity: 'blocking', expected: fd.weight, actual: fb.weight, delta: fb.weight - fd.weight, message: `${label(d)} weight ${fb.weight}, design ${fd.weight}`, fix: `font-weight: ${fd.weight}` });
      }
      // Italic is recorded on both sides (Figma style.italic, computed font-style) and compared like weight. (v4.2)
      if (typeof fd.italic === 'boolean' && typeof fb.italic === 'boolean' && fd.italic !== fb.italic) {
        const style = (v) => (v ? 'italic' : 'normal');
        add({ ...base, kind: 'font', property: 'font-style', severity: 'blocking', expected: style(fd.italic), actual: style(fb.italic), message: `${label(d)} is ${fb.italic ? 'italic' : 'upright'}, design is ${fd.italic ? 'italic' : 'upright'}`, fix: `font-style: ${style(fd.italic)}` });
      }
      if (fd.lineHeight && fb.lineHeight && Math.abs(fd.lineHeight - fb.lineHeight) > tol.lineHeight) {
        const delta = fb.lineHeight - fd.lineHeight;
        add({ ...base, kind: 'font', property: 'line-height', severity: sev('line-height', Math.abs(delta)), expected: fd.lineHeight, actual: fb.lineHeight, delta, unit: 'px', message: `${label(d)} line height ${fmtPx(fb.lineHeight)}, design ${fmtPx(fd.lineHeight)}`, fix: `line-height: ${fmtPx(fd.lineHeight)}` });
      }
      if (Math.abs((fd.letterSpacing || 0) - (fb.letterSpacing || 0)) > tol.letterSpacing) {
        const delta = (fb.letterSpacing || 0) - (fd.letterSpacing || 0);
        add({ ...base, kind: 'font', property: 'letter-spacing', severity: sev('letter-spacing', Math.abs(delta)), expected: fd.letterSpacing || 0, actual: fb.letterSpacing || 0, delta, unit: 'px', message: `${label(d)} letter spacing ${fmtPx(fb.letterSpacing || 0)}, design ${fmtPx(fd.letterSpacing || 0)}`, fix: `letter-spacing: ${fmtPx(fd.letterSpacing || 0)}` });
      }
      if (d.color && b.color) {
        const de = colorDistance(d.color, b.color, d.backdrop);
        if (de > tol.colorDeltaE) {
          const hex = toHex(d.color);
          const tk = tokensFor(tokens, hex, 'color', 'text-color');
          add({ ...base, kind: 'color', property: 'color', severity: sev('color', de), expected: hex, actual: toHex(b.color), delta: Math.round(de * 10) / 10, unit: 'ΔE', token: tk[0] || null, message: `${label(d)} colour ${toHex(b.color)}, design ${hex} (ΔE ${de.toFixed(1)})`, fix: `color: ${tk[0] ? `var(${tk[0]})` : hex}` });
        }
      }
      if (d.lines && b.lines && d.lines !== b.lines) {
        add({ ...base, kind: 'wrap', property: 'line-count', severity: 'noticeable', expected: d.lines, actual: b.lines, delta: b.lines - d.lines, message: `${label(d)} wraps to ${b.lines} line(s), design has ${d.lines}`, fix: 'Check the container width, font and letter spacing so the text wraps as designed.' });
      }
      continue;
    }

    if (d.kind === 'box' || d.kind === 'graphic') {
      const bb = b.box;
      for (const [dim, prop] of [
        ['w', 'width'],
        ['h', 'height'],
      ]) {
        const delta = bb[dim] - d.box[dim];
        if (Math.abs(delta) > tol.size) {
          add({ ...base, kind: 'size', property: prop, severity: sev('size', Math.abs(delta)), expected: d.box[dim], actual: bb[dim], delta, unit: 'px', axis: dim === 'w' ? 'x' : 'y', message: `${label(d)} ${prop} ${fmtPx(bb[dim])}, design ${fmtPx(d.box[dim])}`, fix: `${prop}: ${fmtPx(d.box[dim])}` });
        }
      }
    }
    if (d.kind === 'box') {
      if (d.gradient || b.gradient) {
        // Gradients aren't compared stop by stop; a gradient on one side only is reported. (v4.2)
        if (!!d.gradient !== !!b.gradient) {
          add({ ...base, kind: 'color', property: 'background', severity: 'noticeable', expected: d.gradient ? 'gradient' : toHex(d.fill), actual: b.gradient ? 'gradient' : toHex(b.fill), message: `${label(d)} background is ${b.gradient ? 'a gradient' : 'solid'}, design is ${d.gradient ? 'a gradient' : 'solid'}`, fix: d.gradient ? 'Use the gradient from the design for background-image.' : `background: ${toHex(d.fill)}` });
        }
      } else if (d.fill || b.fill) {
        const de = d.fill && b.fill ? colorDistance(d.fill, b.fill, d.backdrop) : 100;
        if (de > tol.colorDeltaE) {
          const hex = toHex(d.fill);
          const tk = d.fill ? tokensFor(tokens, hex, 'color', d.divider ? 'border' : 'background') : [];
          add({ ...base, kind: 'color', property: d.divider ? 'divider-color' : 'background', severity: sev('color', de), expected: hex, actual: toHex(b.fill), delta: Math.round(Math.min(de, 100) * 10) / 10, unit: 'ΔE', token: tk[0] || null, message: `${label(d)} ${d.divider ? 'line colour' : 'background'} ${toHex(b.fill)}, design ${hex}${de < 100 ? ` (ΔE ${de.toFixed(1)})` : ''}`, fix: `${d.divider ? 'border-color' : 'background-color'}: ${tk[0] ? `var(${tk[0]})` : hex}` });
        }
      }
      if (!d.divider && d.radius && b.radius) {
        const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
        const dr = usedRadii(d.radius, d.box, d.radiusY);
        const br = usedRadii(b.radius, b.box, b.radiusY);
        // Two pills (or circles) have the same corners whatever their size; a size change is reported once, as
        // a size finding, not again as a radius change. (v4.2)
        if (!(fullyRounded(dr, d.box) && fullyRounded(br, b.box))) {
          // Per corner, the larger of the horizontal and vertical differences (Figma corners are circular).
          const deltas = dr.x.map((r, i) => {
            const dx = (br.x[i] ?? 0) - r;
            const dy = (br.y[i] ?? 0) - dr.y[i];
            return Math.abs(dx) >= Math.abs(dy) ? dx : dy;
          });
          const worst = deltas.reduce((m, v, i) => (Math.abs(v) > Math.abs(m.v) ? { v, i } : m), { v: 0, i: 0 });
          if (Math.abs(worst.v) > tol.radius) {
            const i = worst.i;
            const uniform = new Set(dr.x).size === 1;
            const prop = uniform ? 'border-radius' : `border-${names[i]}-radius`;
            const elliptical = Math.abs(br.x[i] - br.y[i]) > 0.5;
            const shown = elliptical ? `${fmtPx(br.x[i])} × ${fmtPx(br.y[i])}` : fmtPx(br.x[i]);
            add({ ...base, kind: 'radius', property: 'radius', severity: sev('radius', Math.abs(worst.v)), expected: dr.x[i], actual: elliptical ? `${Math.round(br.x[i] * 10) / 10} × ${Math.round(br.y[i] * 10) / 10}` : br.x[i], delta: Math.round(worst.v * 10) / 10, unit: 'px', message: `${label(d)} corner radius ${shown}${elliptical ? ' (elliptical)' : ''}, design ${fmtPx(dr.x[i])}`, fix: `${prop}: ${fmtPx(dr.x[i])}` });
          }
        }
      }
      if (!d.divider) {
        const ds = d.stroke;
        const bs = b.stroke;
        if (!!ds !== !!bs) {
          add({ ...base, kind: 'stroke', property: 'border', severity: 'noticeable', expected: ds ? `${fmtPx(ds.width)} ${toHex(ds.color)}` : 'none', actual: bs ? `${fmtPx(bs.width)} ${toHex(bs.color)}` : 'none', message: `${label(d)} border ${bs ? 'present' : 'missing'}; design ${ds ? 'has' : 'has no'} border`, fix: ds ? `border: ${fmtPx(ds.width)} solid ${toHex(ds.color)}` : 'border: none' });
        } else if (ds && bs) {
          // Which sides carry the border (v4.2: an input changed from a box to an underline used to pass).
          const order = ['top', 'right', 'bottom', 'left'];
          const sd = Array.isArray(ds.sides) ? order.filter((x) => ds.sides.includes(x)) : null;
          const sb = Array.isArray(bs.sides) ? order.filter((x) => bs.sides.includes(x)) : null;
          if (sd && sb && sd.join() !== sb.join()) {
            const where = (l) => (l.length === 4 ? 'all sides' : l.join(', '));
            add({ ...base, kind: 'stroke', property: 'border-sides', severity: 'noticeable', expected: where(sd), actual: where(sb), message: `${label(d)} border on ${where(sb)}, design on ${where(sd)}`, fix: sd.length === 4 ? `border: ${fmtPx(ds.width)} solid ${toHex(ds.color)}` : `${order.map((x) => `border-${x}: ${sd.includes(x) ? `${fmtPx(ds.width)} solid ${toHex(ds.color)}` : 'none'}`).join('; ')}` });
          }
          if (Math.abs(ds.width - bs.width) > tol.strokeWidth) {
            add({ ...base, kind: 'stroke', property: 'border-width', severity: 'noticeable', expected: ds.width, actual: bs.width, delta: bs.width - ds.width, unit: 'px', message: `${label(d)} border width ${fmtPx(bs.width)}, design ${fmtPx(ds.width)}`, fix: `border-width: ${fmtPx(ds.width)}` });
          }
          const de = colorDistance(ds.color, bs.color, d.backdrop);
          if (de > tol.colorDeltaE) {
            add({ ...base, kind: 'color', property: 'border-color', severity: sev('color', de), expected: toHex(ds.color), actual: toHex(bs.color), delta: Math.round(de * 10) / 10, unit: 'ΔE', message: `${label(d)} border colour ${toHex(bs.color)}, design ${toHex(ds.color)}`, fix: `border-color: ${toHex(ds.color)}` });
          }
        }
      }
    }
  }

  // ---- Spacing relations ----
  const useTree = !!designDoc.tree;
  const rels = useTree ? treeRelations(designDoc, design) : designRelations(design);
  const measureFn = useTree ? measureTree : measure;
  const getD = (id) => dById.get(id);
  const getB = (id) => map.get(id);
  const firstId = (item) => (!item ? null : item.type === 'el' ? item.id : item.members[0]);
  const membersOf = (item) => (!item ? [] : item.type === 'el' ? [item.id] : item.members);
  // Width difference of a one-line text drawn with the same words and font on both sides: font rendering, not
  // a mistake. Limited to 1px of rounding plus 5% of the width, at most TEXT_RENDERING_LIMIT; beyond that something
  // else is going on (word-spacing, a fallback font). (v4.2)
  const textDrift = (id) => {
    const d = getD(id);
    const b = getB(id);
    if (!d || !b || d.kind !== 'text' || b.kind !== 'text' || !d.hug || norm(d.text) !== norm(b.text)) return null;
    const f = d.font || {};
    const g = b.font || {};
    const same =
      String(f.family || '').toLowerCase() === String(g.family || '').toLowerCase() &&
      Math.abs((f.size ?? 0) - (g.size ?? 0)) < 0.01 &&
      f.weight === g.weight &&
      !!f.italic === !!g.italic &&
      Math.abs((f.letterSpacing || 0) - (g.letterSpacing || 0)) < 0.05;
    if (!same || (b.lines ?? 1) > 1) return null;
    const dw = b.box.w - d.box.w;
    return Math.abs(dw) <= Math.min(TEXT_RENDERING_LIMIT, 1 + 0.05 * d.box.w) ? dw : null;
  };
  const measuredRelations = [];
  for (const rel of rels) {
    const dv = measureFn(rel, getD);
    const bv = measureFn(rel, getB);
    if (dv == null || bv == null) continue;
    measuredRelations.push(rel);
    const delta = bv - dv;
    if (Math.abs(delta) <= tol.spacing) continue;
    if (useTree && Math.abs(delta - textRenderingShift(rel, designDoc, textDrift)) <= tol.spacing) continue;
    let involved;
    let ownerId;
    let containerId;
    let msgBase;
    let cssHint;
    if (useTree) {
      involved = [...membersOf(rel.a), ...membersOf(rel.b)];
      containerId = rel.frame.painted || null;
      ownerId = rel.type.startsWith('inset') && containerId ? containerId : firstId(rel.b) || firstId(rel.a);
      msgBase = RELATION_LABEL[rel.type](rel);
      cssHint = CSS_HINT[rel.type];
    } else {
      const A = dById.get(rel.a);
      const Bel = rel.b ? dById.get(rel.b) : null;
      const C = rel.container ? dById.get(rel.container) : null;
      involved = [rel.a, rel.b].filter(Boolean);
      containerId = rel.container || null;
      ownerId = rel.type.startsWith('inset') || rel.type === 'center-x' ? rel.container : rel.b || rel.a;
      msgBase = RELATION_TEXT[rel.type]({ A, B: Bel, C });
      cssHint = RELATION_CSS[rel.type];
    }
    const tk = /^(gap|inset)/.test(rel.type) ? tokensFor(tokens, dv, 'px', 'spacing') : [];
    let fix = `${cssHint}: ${fmtPx(dv)}${tk[0] ? ` (var(${tk[0]}))` : ''}`;
    const bc = containerId ? map.get(containerId) : null;
    if (rel.type.startsWith('inset') && bc?.padding) {
      const side = { 'inset-top': 't', 'inset-bottom': 'b', 'inset-left': 'l', 'inset-right': 'r' }[rel.type];
      const target = Math.round(bc.padding[side] - delta);
      if (target >= 0) {
        const ttk = tokensFor(tokens, target, 'px', 'spacing');
        fix = `${cssHint}: ${fmtPx(target)}${ttk[0] ? ` (var(${ttk[0]}))` : ''} — currently ${fmtPx(bc.padding[side])}`;
      } else {
        // Padding can't go below zero, so the extra space comes from the item's own margin. (v4.2)
        fix = `Remove ${fmtPx(Math.abs(delta))} of space at this edge. It isn't in the container's padding (${fmtPx(bc.padding[side])}), so check the margin of the item next to it.`;
      }
    }
    const dBoxes = [];
    const bBoxes = [];
    if (useTree) {
      for (const it of [rel.a, rel.b].filter(Boolean)) {
        const g1 = itemGeom(it, getD);
        const g2 = itemGeom(it, getB);
        if (g1) dBoxes.push(g1.box);
        if (g2) bBoxes.push(shift(g2.box, al.dx, al.dy));
      }
      if (containerId) {
        dBoxes.push(dById.get(containerId).box);
        if (bc) bBoxes.push(shift(bc.box, al.dx, al.dy));
      }
    } else {
      for (const id of [rel.a, rel.b, rel.container].filter(Boolean)) {
        if (dById.get(id)) dBoxes.push(dById.get(id).box);
        if (map.get(id)) bBoxes.push(shift(map.get(id).box, al.dx, al.dy));
      }
    }
    add({
      designId: ownerId,
      buildId: ownerId ? map.get(ownerId)?.id : null,
      relation: { type: rel.type, involved, container: containerId, frame: useTree ? rel.frame.name : null, justify: useTree ? rel.frame.justify : null, items: useTree ? [rel.a.name, rel.b?.name].filter(Boolean) : null },
      relatedRef: rel.id,
      kind: 'spacing',
      property: rel.type,
      severity: sev('spacing', Math.abs(delta)),
      expected: Math.round(dv * 10) / 10,
      expectedKey: Math.round(dv),
      actual: Math.round(bv * 10) / 10,
      delta: Math.round(delta * 10) / 10,
      unit: 'px',
      token: tk[0] || null,
      boxes: { design: dBoxes, build: bBoxes },
      message: `${msgBase}: ${fmtPx(bv)}, design ${fmtPx(dv)}`,
      fix,
    });
  }

  // ---- Missing and extra ----
  for (const d of unmatchedDesign) {
    add({ designId: d.id, buildId: null, kind: 'missing', property: 'presence', severity: 'blocking', expected: label(d), actual: 'not found', boxes: { design: d.box, build: null }, message: `${label(d)} is in the design but not in the build`, fix: `Add ${d.kind === 'text' ? `the text “${d.text}”` : `the ${d.kind}`} shown in the design.` });
  }
  // Extras are identified by what they are, not by their selector (which uses :nth-of-type and shifts when
  // something is inserted earlier): their text, or tag and size. Identical extras are numbered in page order,
  // so accepting one doesn't accept its duplicates. (v4.2)
  const seenExtra = new Map();
  for (const b of unmatchedBuild) {
    const ref = stableBuildRef(b);
    const n = (seenExtra.get(ref) || 0) + 1;
    seenExtra.set(ref, n);
    const what = b.kind === 'text' ? label(b) : `${b.ref?.tag || b.kind} ${Math.round(b.box.w)}×${Math.round(b.box.h)}`;
    add({ designId: null, buildId: b.id, kind: 'extra', property: 'presence', severity: 'noticeable', expected: 'not in design', actual: n > 1 ? `${what} (#${n})` : what, extraRef: n > 1 ? `${ref}#${n}` : ref, boxes: { design: null, build: shift(b.box, al.dx, al.dy) }, message: `${label(b)} is in the build but not in the design`, fix: 'Remove it, or add it to the design if it is intended.' });
  }

  // ---- Positions for elements that no relation covers ----
  const covered = new Set();
  for (const r of measuredRelations) {
    if (useTree) [r.a, r.b].filter(Boolean).forEach((it) => membersOf(it).forEach((id) => covered.add(id)));
    else [r.a, r.b].filter(Boolean).forEach((id) => covered.add(id));
  }
  for (const d of design) {
    if (d.root || covered.has(d.id)) continue;
    const b = map.get(d.id);
    if (!b) continue;
    const ed = edges(d);
    const eb = edges(b);
    const dx = (ed.left ?? ed.cx ?? ed.right) - ((ed.left != null ? eb.left : ed.cx != null ? eb.cx : eb.right) - al.dx);
    const dy = ed.top - (eb.top - al.dy);
    const off = Math.hypot(dx, dy);
    if (off > tol.position) {
      add({ designId: d.id, buildId: b.id, kind: 'position', property: 'position', severity: sev('spacing', off), expected: `${fmtPx(ed.left ?? ed.cx ?? ed.right)}, ${fmtPx(ed.top)}`, actual: `${fmtPx((eb.left ?? eb.cx) - al.dx)}, ${fmtPx(eb.top - al.dy)}`, delta: Math.round(off * 10) / 10, unit: 'px', boxes: { design: d.box, build: shift(b.box, al.dx, al.dy) }, message: `${label(d)} is ${fmtPx(off)} away from its designed position`, fix: 'Check the margins and alignment around this element.' });
    }
  }

  markConsequences(deviations, design, tol);

  // ---- Score ----
  const units = new Map(); // unit key -> penalty
  for (const dev of deviations) {
    if (dev.consequenceOf) continue;
    const key = dev.relatedRef || dev.designId || dev.buildId;
    units.set(key, Math.min(1, (units.get(key) || 0) + SEVERITY_WEIGHT[dev.severity]));
  }
  const maxUnits = design.filter((e) => !e.root).length + measuredRelations.length;
  const penalty = [...units.values()].reduce((a, b) => a + b, 0);
  // v4.2: an empty design used to score 100% whatever the build held.
  const fidelity = maxUnits ? Math.max(0, Math.round(100 * (1 - penalty / maxUnits))) : penalty > 0 ? 0 : 100;
  const counts = { blocking: 0, noticeable: 0, cosmetic: 0, consequences: 0 };
  for (const d of deviations) {
    if (d.consequenceOf) counts.consequences++;
    else counts[d.severity]++;
  }
  const order = { blocking: 0, noticeable: 1, cosmetic: 2 };
  deviations.sort((a, b) => (!!a.consequenceOf - !!b.consequenceOf) || order[a.severity] - order[b.severity] || Math.abs(b.delta || 0) - Math.abs(a.delta || 0));
  deviations.forEach((d, i) => {
    d.id = `dev-${i + 1}`;
  });

  return {
    schema: 'presscheck.result/1',
    fidelity,
    counts,
    alignment: al,
    tolerances: tol,
    stats: { designElements: design.length, buildElements: build.length, matched: map.size, relations: measuredRelations.length },
    matches: [...map.entries()].map(([did, b]) => ({ design: did, build: b.id, selector: b.ref?.selector || null })),
    design: design.map(slim),
    build: build.map((e) => slim({ ...e, box: shift(e.box, al.dx, al.dy) })),
    deviations,
  };
}

function slim(e) {
  return { id: e.id, kind: e.kind, name: e.name, box: e.box, text: e.text, ref: e.ref, parent: e.parent, root: !!e.root };
}

/** Mark deviations that are explained by another deviation so they do not count twice. */
function markConsequences(devs, design, tol = DEFAULT_TOLERANCES) {
  const byElement = new Map();
  for (const d of devs) {
    if (!d.designId) continue;
    if (!byElement.has(d.designId)) byElement.set(d.designId, []);
    byElement.get(d.designId).push(d);
  }
  const sizeChanging = new Set(['font-size', 'line-height', 'line-count', 'height', 'width', 'font-weight', 'font-style', 'letter-spacing', 'text', 'font-family']);
  // Edges measured from the start of a start-packed frame (top, left) do not move when the element itself
  // grows or shrinks; only its far edge does. (v4: before, any size change made these relations knock-ons,
  // which hid real padding mistakes behind unrelated type changes on the same element.)
  const START_EDGE = new Set(['inset-top', 'align-top', 'inset-left', 'align-left']);
  const startPacked = (r) => !['center', 'end', 'space-between'].includes(r.justify);
  const near = (a, b) => Math.abs(a - b) <= 0.5;
  const within = (b, o) => b.x >= o.x - 1 && b.y >= o.y - 1 && b.x + b.w <= o.x + o.w + 1 && b.y + b.h <= o.y + o.h + 1;
  // A missing element explains a relation only when it formed the edge the relation measures.
  const missingMatters = (d, m) => {
    const mb = m.boxes?.design;
    const items = Array.isArray(d.boxes?.design) ? d.boxes.design : [d.boxes?.design];
    if (!mb || !items[0]) return true;
    const t = d.relation.type;
    if ((t === 'inset-top' || t === 'align-top') && startPacked(d.relation)) return near(mb.y, items[0].y);
    if ((t === 'inset-left' || t === 'align-left') && startPacked(d.relation)) return near(mb.x, items[0].x);
    if ((t === 'gap-v' || t === 'gap-h') && items[1]) {
      const [A, B] = items;
      const v = t === 'gap-v';
      if (within(mb, A)) return v ? near(mb.y + mb.h, A.y + A.h) : near(mb.x + mb.w, A.x + A.w);
      if (within(mb, B)) return v ? near(mb.y, B.y) : near(mb.x, B.x);
    }
    return true;
  };
  // A size change only moves edges on its own axis (v4): a taller box does not shift anything sideways.
  const H_REL = new Set(['gap-h', 'inset-left', 'inset-right', 'align-left', 'align-right', 'align-cx', 'pos-x']);
  const ONLY_V = new Set(['height', 'line-height', 'line-count']);
  const ONLY_H = new Set(['width', 'letter-spacing']);
  const sameAxisChange = (relType, prop) => (H_REL.has(relType) ? !ONLY_V.has(prop) : !ONLY_H.has(prop));
  // How much an element's box grew (+) or shrank (-) on one axis (design box vs matched build box).
  // null = not measurable.
  const grewBy = (x, horizontal) => {
    const bd = x.boxes?.design;
    const bb = x.boxes?.build;
    if (!bd || !bb || Array.isArray(bd) || Array.isArray(bb)) return null;
    return horizontal ? bb.w - bd.w : bb.h - bd.h;
  };
  const slack = Math.max(1, tol.spacing ?? 1);
  // Can a change of size (or of a gap inside a group) of `cause` px explain a spacing change of `delta` px?
  // Distances to an edge or a neighbour (insets, alignments to an edge, gaps) can only shrink when things grow,
  // and by no more than they grew; a centre offset moves by at most half. (v4.2: before, the direction was
  // ignored, so a 30px taller line "explained" 30px more padding below it.)
  const CENTRE = new Set(['align-cx', 'align-cy', 'center-x']);
  const explainsBy = (relType, delta, cause) =>
    CENTRE.has(relType) ? Math.abs(delta) <= Math.abs(cause) / 2 + slack : delta * cause < 0 && Math.abs(delta) <= Math.abs(cause) + slack;
  // 1. Relations whose measured edge moved because an element changed size or went missing are consequences.
  for (const d of devs) {
    if (d.kind !== 'spacing' || !d.relation) continue;
    const involved = d.relation.involved || [];
    const missing = devs.find((x) => x.kind === 'missing' && involved.includes(x.designId) && missingMatters(d, x));
    if (missing) {
      d.consequenceOf = missing.signature;
      continue;
    }
    // In flow layouts a gap does not change when a neighbour changes size, so a gap deviation is its own cause,
    // except in frames that distribute free space (space-between), where widths move the gap.
    const isGap = d.relation.type === 'gap-v' || d.relation.type === 'gap-h';
    if (isGap && d.relation.justify !== 'space-between') continue;
    // Content centred (or spread) in a frame: its insets follow the frame's own size. (v4)
    const t1 = d.relation.type;
    if (/^inset-/.test(t1) && ['center', 'space-between'].includes(d.relation.justify) && d.relation.container) {
      const dim = t1 === 'inset-left' || t1 === 'inset-right' ? 'width' : 'height';
      const own = (byElement.get(d.relation.container) || []).find((x) => x.kind === 'size' && x.property === dim && !x.consequenceOf);
      if (own) {
        d.consequenceOf = own.signature;
        continue;
      }
    }
    if (START_EDGE.has(d.relation.type) && startPacked(d.relation)) continue;
    // v4.2: a size change can only explain as much of the spacing change as the elements actually grew or
    // shrank on that axis. Before, any size change on an involved element (say a 2px line-height) turned a
    // 30px padding mistake into a knock-on and opened the gate.
    const horizontal = H_REL.has(d.relation.type);
    let cause = null;
    let growth = 0;
    let measurable = true;
    for (const id of involved) {
      const owns = (byElement.get(id) || []).filter((x) => x !== d && sizeChanging.has(x.property) && sameAxisChange(d.relation.type, x.property) && !x.consequenceOf);
      if (!owns.length) continue;
      cause = cause || owns[0];
      const g = grewBy(owns[0], horizontal);
      if (g == null) measurable = false;
      else growth += g;
    }
    if (cause && measurable && typeof d.delta === 'number' && explainsBy(d.relation.type, d.delta, growth)) d.consequenceOf = cause.signature;
  }
  // 2. A relation about a whole group is explained by a relation inside that group (e.g. a right-aligned
  //    button group moves because the gap between its buttons changed).
  const spacing = devs.filter((d) => d.kind === 'spacing' && d.relation?.involved?.length);
  spacing.sort((a, b) => a.relation.involved.length - b.relation.involved.length);
  for (const d of spacing) {
    if (d.consequenceOf) continue;
    // As in step 1: in a flow layout a group growing pushes its neighbour along, so the gap between them is
    // its own cause (except where the frame spreads free space). (22 Dec review: step 2 ignored this.)
    if ((d.relation.type === 'gap-v' || d.relation.type === 'gap-h') && d.relation.justify !== 'space-between') continue;
    const set = new Set(d.relation.involved);
    const horizontal = H_REL.has(d.relation.type);
    // Only spacing *between* members can move a group (v4: an item-to-edge alignment inside the group is not a cause).
    // v4.2: and only a gap on the same axis, by at most as much as those gaps changed: a 2px horizontal gap
    // between two tabs can't explain a 30px vertical gap above the tab row.
    const causes = spacing.filter(
      (x) =>
        x !== d &&
        !x.consequenceOf &&
        /^gap-/.test(x.relation.type) &&
        (x.relation.type === 'gap-h') === horizontal &&
        x.relation.involved.length < set.size &&
        x.relation.involved.every((id) => set.has(id)),
    );
    // Wider gaps inside a group make the group bigger, exactly like a size change. (v4.2: signed, see above.)
    const grown = causes.reduce((a, x) => a + (x.delta || 0), 0);
    if (causes.length && typeof d.delta === 'number' && explainsBy(d.relation.type, d.delta, grown)) d.consequenceOf = causes[0].signature;
  }
  // 2b. The same offset on several items of one frame (e.g. every child 4px off the card's left edge) has one
  //     cause, the frame's padding: the first such relation is reported, the rest point to it. (v4)
  const firstOf = new Map();
  for (const d of devs) {
    if (d.kind !== 'spacing' || !d.relation || d.consequenceOf || !d.relation.container || typeof d.delta !== 'number') continue;
    if (!['align-left', 'align-right', 'align-top', 'align-bottom'].includes(d.relation.type)) continue;
    const key = `${d.relation.type}|${d.relation.container}|${Math.round(d.delta * 2) / 2}`;
    if (firstOf.has(key)) d.consequenceOf = firstOf.get(key).signature;
    else firstOf.set(key, d);
  }
  // 3. A container's size change is a consequence of spacing, size or presence changes inside it on the same axis.
  const childrenOf = new Map();
  for (const e of design) {
    if (!e.parent) continue;
    if (!childrenOf.has(e.parent)) childrenOf.set(e.parent, []);
    childrenOf.get(e.parent).push(e.id);
  }
  const descendants = (id, acc = new Set()) => {
    for (const c of childrenOf.get(id) || []) {
      acc.add(c);
      descendants(c, acc);
    }
    return acc;
  };
  for (const d of devs) {
    if (d.kind !== 'size' || !d.designId || d.consequenceOf) continue;
    const inside = descendants(d.designId);
    const axisV = d.axis === 'y';
    const insideChange = (x) => {
      if (x === d) return false;
      if (x.kind === 'spacing' && x.relation) {
        const t = x.relation.type;
        const sameAxis = axisV ? ['gap-v', 'inset-top', 'inset-bottom'].includes(t) : ['gap-h', 'inset-left', 'inset-right'].includes(t);
        // Only spacing measured inside the container: its own padding or gaps, or a relation whose items are
        // all inside it. v4.2: before, one item inside was enough, so the gap above a field (which spans the
        // field's label, input and placeholder) made the input's own height change look like a side effect.
        const inv = x.relation.involved || [];
        return sameAxis && (x.relation.container === d.designId || inside.has(x.relation.container) || (inv.length > 0 && inv.every((id) => inside.has(id))));
      }
      if (x.designId && inside.has(x.designId)) return ['missing', 'size', 'wrap', 'font'].includes(x.kind);
      return false;
    };
    const explains = (x) => !x.consequenceOf && insideChange(x);
    // Prefer the most direct cause: a missing element, then spacing, then a child's size, wrapping, type. (v4)
    const rank = (x) => ['missing', 'spacing', 'size', 'wrap', 'font'].indexOf(x.kind);
    const found = devs.filter(explains);
    const cause = found.slice().sort((a, b) => rank(a) - rank(b))[0];
    // v4.2: the container can't have changed by much more than everything inside it changed on that axis (a
    // missing element counts as any amount). Before, any small change inside covered the container's own size
    // mistake, say a button made 20px taller behind a 2px line-height change of its label. Side effects inside
    // count too (several equal gaps are filed under the first one), except the ones that follow from this
    // container's own size (insets of centred content). Up to twice the measured total is allowed, because
    // not every change inside is measured (sub-tolerance gaps, line boxes): the benchmark's inbox list grows
    // 2px more than its two measured gaps.
    const budget = devs.filter((x) => insideChange(x) && x.consequenceOf !== d.signature).reduce((a, x) => {
      if (x.kind === 'missing') return Infinity;
      if (x.kind === 'spacing') return a + Math.abs(x.delta || 0);
      const g = grewBy(x, !axisV);
      return g == null ? Infinity : a + Math.abs(g);
    }, 0);
    const own = typeof d.delta === 'number' ? Math.abs(d.delta) : grewBy(d, !axisV) == null ? 0 : Math.abs(grewBy(d, !axisV));
    if (cause && own <= 2 * budget + slack) d.consequenceOf = cause.signature;
  }
}
