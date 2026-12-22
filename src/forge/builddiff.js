// What changed between two builds, measured from their captures (not taken from anyone's description of
// the change). Text elements whose tag and text are unique on both sides are paired by that, everything else
// by kind + CSS selector: selectors use :nth-of-type, so an element inserted earlier would otherwise shift
// the pairing and report unchanged elements as removed and added. Style properties are compared at the
// precision the capture records. The Workspace view shows this as a CSS-style diff.
import { toHex } from '../core/index.js';

const round = (v) => Math.round(v * 2) / 2; // capture boxes are sub-pixel; half-pixel steps are enough
const pxs = (v) => `${round(v)}px`;
const colour = (c) => (c ? (c.a < 0.995 ? `${toHex(c)} ${Math.round(c.a * 100)}%` : toHex(c)) : 'none');

const textKey = (e) => `${e.tag || ''}|${String(e.text || '').replace(/\s+/g, ' ').trim().toLowerCase()}${e.placeholder ? '|placeholder' : ''}`;

/** Pairs of [before, after] text elements that are unique by tag + text on both sides. */
function pairTexts(aEls, bEls) {
  const count = (els) => {
    const m = new Map();
    for (const e of els) if (e.kind === 'text' && e.text) m.set(textKey(e), (m.get(textKey(e)) || 0) + 1);
    return m;
  };
  const ca = count(aEls);
  const cb = count(bEls);
  const byKey = new Map(bEls.filter((e) => e.kind === 'text' && e.text && cb.get(textKey(e)) === 1).map((e) => [textKey(e), e]));
  const pairs = [];
  for (const e of aEls) if (e.kind === 'text' && e.text && ca.get(textKey(e)) === 1 && byKey.has(textKey(e))) pairs.push([e, byKey.get(textKey(e))]);
  return pairs;
}

function keyed(elements) {
  const seen = new Map();
  const out = new Map();
  for (const e of elements) {
    const base = `${e.kind}|${e.selector || e.tag || '?'}${e.placeholder ? '|placeholder' : ''}`;
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    out.set(n ? `${base}#${n}` : base, e);
  }
  return out;
}

function sides(p) {
  if (!p) return null;
  const v = [p.t, p.r, p.b, p.l].map(round);
  if (v.every((x) => x === v[0])) return `${v[0]}px`;
  if (v[0] === v[2] && v[1] === v[3]) return `${v[0]}px ${v[1]}px`;
  return v.map((x) => `${x}px`).join(' ');
}
function radius(r, ry) {
  if (!r) return null;
  const one = (a) => {
    const v = a.map(round);
    return v.every((x) => x === v[0]) ? `${v[0]}px` : v.map((x) => `${x}px`).join(' ');
  };
  // Elliptical corners in CSS shorthand: horizontal radii / vertical radii.
  return ry && ry.some((y, i) => Math.abs(y - r[i]) > 0.01) ? `${one(r)} / ${one(ry)}` : one(r);
}
const SIDES = ['top', 'right', 'bottom', 'left'];

/** CSS-like property values of one captured element. */
export function describe(e) {
  const p = {};
  p.width = pxs(e.box.w);
  p.height = pxs(e.box.h);
  if (e.kind === 'box') {
    p.background = e.gradient ? 'gradient' : colour(e.fill);
    if (e.stroke) {
      p.border = `${round(e.stroke.width)}px ${colour(e.stroke.color)}`;
      const sides = Array.isArray(e.stroke.sides) ? e.stroke.sides : e.stroke.uniform === false ? null : SIDES;
      if (sides) p['border-sides'] = sides.length >= 4 ? 'all' : SIDES.filter((s) => sides.includes(s)).join(' ');
    } else p.border = 'none';
    if (e.radius) p['border-radius'] = radius(e.radius, e.radiusY);
    if (e.padding) p.padding = sides(e.padding);
    if (e.gap) p.gap = e.gap.row === e.gap.column ? pxs(e.gap.row) : `${pxs(e.gap.row)} ${pxs(e.gap.column)}`;
  }
  if (e.kind === 'text') {
    p['font-size'] = pxs(e.font.size);
    p['font-weight'] = String(e.font.weight);
    if (e.font.italic) p['font-style'] = 'italic';
    p['line-height'] = pxs(e.font.lineHeight);
    if (e.font.letterSpacing) p['letter-spacing'] = `${Math.round(e.font.letterSpacing * 100) / 100}px`;
    p.color = colour(e.color);
    p['text-align'] = e.align;
    p.content = `“${e.text}”`;
  }
  return p;
}

function labelOf(e) {
  if (e.kind === 'text') return `“${e.text.length > 40 ? `${e.text.slice(0, 39)}…` : e.text}”`;
  const sel = e.selector || e.tag || 'element';
  const parts = sel.split(' > ');
  return parts.slice(-2).join(' > ');
}

/**
 * @returns {{ changes: Array<{selector, label, kind, status: 'changed'|'added'|'removed', props: Array<{name, before, after}>}>, moved: number, moves: Array<{selector,label,dx,dy}>, compared: number }}
 * Position-only changes are counted in `moved` (they usually follow from a change elsewhere).
 */
export function buildDiff(beforeCapture, afterCapture) {
  const aEls = beforeCapture?.elements || [];
  const bEls = afterCapture?.elements || [];
  const textPairs = pairTexts(aEls, bEls);
  const pairedA = new Set(textPairs.map(([x]) => x));
  const pairedB = new Set(textPairs.map(([, y]) => y));
  const a = keyed(aEls.filter((e) => !pairedA.has(e)));
  const b = keyed(bEls.filter((e) => !pairedB.has(e)));
  const pairs = [...textPairs.map(([x, y]) => [x, y]), ...[...a].map(([k, ea]) => [ea, b.get(k)])];
  const changes = [];
  const moves = [];
  let moved = 0;
  let compared = 0;
  for (const [ea, eb] of pairs) {
    if (!eb) {
      changes.push({ selector: ea.selector, label: labelOf(ea), kind: ea.kind, status: 'removed', props: [] });
      continue;
    }
    compared++;
    const da = describe(ea);
    const db = describe(eb);
    // Size follows from text content and font for text runs; report it only when nothing else changed there.
    const props = [];
    for (const name of new Set([...Object.keys(da), ...Object.keys(db)])) {
      if (da[name] !== db[name]) props.push({ name, before: da[name] ?? '—', after: db[name] ?? '—' });
    }
    const own = props.filter((x) => !(ea.kind === 'text' && (x.name === 'width' || x.name === 'height')));
    const keep = own.length ? own : props;
    if (keep.length) changes.push({ selector: eb.selector, label: labelOf(eb), kind: eb.kind, status: 'changed', props: keep });
    else if (Math.abs(ea.box.x - eb.box.x) > 0.5 || Math.abs(ea.box.y - eb.box.y) > 0.5) {
      moved++;
      moves.push({ selector: eb.selector, label: labelOf(eb), dx: round(eb.box.x - ea.box.x), dy: round(eb.box.y - ea.box.y) });
    }
  }
  for (const [k, eb] of b) if (!a.has(k)) changes.push({ selector: eb.selector, label: labelOf(eb), kind: eb.kind, status: 'added', props: [] });
  // Keep the capture order of the newer build, so the list reads top to bottom.
  const order = new Map(bEls.map((e, i) => [e.selector, i]));
  changes.sort((x, y) => (order.get(x.selector) ?? 1e9) - (order.get(y.selector) ?? 1e9));
    moves.sort((m, n) => Math.abs(n.dy) + Math.abs(n.dx) - (Math.abs(m.dy) + Math.abs(m.dx)));
  return { changes, moved, moves: moves.slice(0, 8), compared };
}
